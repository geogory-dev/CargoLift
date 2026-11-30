import {
  afterNextRender,
  Component,
  DestroyRef,
  computed,
  effect,
  ElementRef,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Api } from '../core/api';
import {
  altitudeLabel,
  BODY_LABEL,
  lastSeenLabel,
  liveStats,
  projectAircraft,
  speedLabel,
  tonnesLabel,
  typeLabel,
  updatedLabel,
  visibleAircraft,
  type HubFilter,
  type LiveAircraft,
  type LiveSnapshot,
  type MapBounds,
} from '../live/model';
import { Badge } from '../ui/badge';
import { InlineAlert } from '../ui/inline-alert';
import { KpiCard } from '../ui/kpi-card';

const STYLE = 'https://tiles.openfreemap.org/styles/liberty';
const BBOX: [[number, number], [number, number]] = [
  [100.5, 0.5],
  [115, 23.2],
];
// Wider than the poll box so the three hubs can be framed, and tight enough that
// zooming out cannot slide onto a repeated copy of the world.
const MAX_BOUNDS: [[number, number], [number, number]] = [
  [70, -15],
  [145, 40],
];
const HUB_VIEW: Record<Exclude<HubFilter, 'all'>, { center: [number, number]; zoom: number }> = {
  KUL: { center: [101.71, 2.75], zoom: 7 },
  SIN: { center: [103.99, 1.35], zoom: 7 },
  HKG: { center: [113.91, 22.31], zoom: 7 },
};

// Nose points north so true_track rotation matches the map.
const PLANE_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" stroke="#fff" stroke-width="1.25" stroke-linejoin="round" paint-order="stroke" transform="rotate(-45 12 12)" d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z"/></svg>`;

@Component({
  selector: 'app-live',
  imports: [Badge, InlineAlert, KpiCard],
  templateUrl: './live.html',
  styleUrl: './live.css',
})
export class LivePage {
  private readonly api = inject(Api);
  private readonly destroyRef = inject(DestroyRef);
  private readonly mapHost = viewChild<ElementRef<HTMLElement>>('map');
  private maplib?: typeof import('maplibre-gl');
  private map?: import('maplibre-gl').Map;
  private readonly markers = new Map<string, import('maplibre-gl').Marker>();
  private frame = 0;
  private destroyed = false;
  private readonly reduceMotion =
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  readonly snapshot = signal<LiveSnapshot | null>(null);
  readonly hub = signal<HubFilter>('all');
  readonly freightersOnly = signal(false);
  readonly selectedId = signal<string | null>(null);
  readonly bounds = signal<MapBounds | null>(null);
  readonly now = signal(Date.now());
  readonly mapReady = signal(false);
  readonly error = signal('');

  readonly visible = computed(() =>
    visibleAircraft(
      this.snapshot()?.aircraft ?? [],
      this.hub(),
      this.freightersOnly(),
      this.bounds(),
    ),
  );
  readonly selected = computed(
    () => this.snapshot()?.aircraft.find((item) => item.icao24 === this.selectedId()) ?? null,
  );
  readonly stats = computed(() => {
    const totals = liveStats(this.visible());
    return {
      count: totals.count,
      freighters: totals.freighters,
      tonnes: totals.tonnes.toLocaleString('en-GB', { maximumFractionDigits: 1 }),
    };
  });
  readonly badge = computed(() => {
    const source = this.snapshot()?.source;
    if (source === 'live') return { text: 'Live from OpenSky', tone: 'info' as const };
    if (source === 'replay') return { text: 'Replay', tone: 'warn' as const };
    return { text: 'Connecting', tone: 'neutral' as const };
  });
  readonly updated = computed(() => updatedLabel(this.snapshot()?.generated_at ?? 0, this.now()));
  readonly note = computed(() => {
    const source = this.snapshot()?.source;
    if (source === 'replay') {
      return 'Replay of synthetic positions. OpenSky is not being called.';
    }
    if (source === 'live') {
      return 'Icons move forward from the last OpenSky fix until the next poll. Cargo tonnes are planning figures, not weighed loads.';
    }
    return 'Waiting for positions.';
  });

  protected readonly bodyLabel = BODY_LABEL;
  protected readonly typeLabel = typeLabel;
  protected readonly tonnesLabel = tonnesLabel;
  protected readonly altitudeLabel = altitudeLabel;
  protected readonly speedLabel = speedLabel;
  protected readonly lastSeen = (aircraft: LiveAircraft) =>
    lastSeenLabel(aircraft.last_contact, this.now());

  constructor() {
    effect((onCleanup) => {
      if (!this.api.ready()) return;
      const base = this.api.base();
      let closed = false;
      const apply = (snapshot: LiveSnapshot) => {
        if (closed) return;
        this.snapshot.set(snapshot);
        this.error.set('');
        this.now.set(Date.now());
      };
      const source = new EventSource(`${base}/live/stream`);
      source.onmessage = (event: MessageEvent) => {
        try {
          apply(JSON.parse(String(event.data)) as LiveSnapshot);
        } catch {
          if (!this.snapshot())
            this.error.set('The live stream sent a snapshot the page could not read.');
        }
      };
      source.onerror = () => {
        if (this.snapshot() || source.readyState !== EventSource.CLOSED) return;
        this.error.set('The live stream is not connected.');
      };
      void this.api
        .get<LiveSnapshot>('/live/snapshot')
        .then(apply)
        .catch(() => {
          if (!this.snapshot()) this.error.set('The live snapshot is not available.');
        });
      const clock = setInterval(() => this.now.set(Date.now()), 15_000);
      onCleanup(() => {
        closed = true;
        clearInterval(clock);
        source.close();
      });
    });

    effect(() => {
      const aircraft = this.visible();
      const selected = this.selectedId();
      if (!this.mapReady()) return;
      untracked(() => this.syncMarkers(aircraft, selected));
    });

    afterNextRender(() => {
      void this.loadMap();
    });

    this.destroyRef.onDestroy(() => {
      this.destroyed = true;
      cancelAnimationFrame(this.frame);
      this.markers.clear();
      this.map?.remove();
      this.map = undefined;
    });
  }

  setHub(event: Event) {
    const select = event.target;
    if (!(select instanceof HTMLSelectElement)) return;
    const value = select.value;
    if (value !== 'all' && value !== 'KUL' && value !== 'SIN' && value !== 'HKG') return;
    this.hub.set(value);
    this.focusHub(value);
  }

  setFreighters(event: Event) {
    const input = event.target;
    if (input instanceof HTMLInputElement) this.freightersOnly.set(input.checked);
  }

  private async loadMap() {
    const container = this.mapHost()?.nativeElement;
    if (!container || this.map || this.destroyed) return;
    await import('maplibre-gl/dist/maplibre-gl.css');
    const maplibregl = await import('maplibre-gl');
    if (this.destroyed) return;
    this.maplib = maplibregl;
    // The dev server will not serve the worker that ships beside maplibre-gl.
    // prestart and prebuild copy it into public/maplibre.
    maplibregl.setWorkerUrl(new URL('maplibre/maplibre-gl-worker.mjs', document.baseURI).href);
    const map = new maplibregl.Map({
      container,
      style: STYLE,
      center: [108, 12],
      zoom: 4,
      attributionControl: {
        compact: false,
        customAttribution: 'Flight data © The OpenSky Network',
      },
      dragRotate: false,
      pitchWithRotate: false,
      fadeDuration: 0,
      renderWorldCopies: false,
      maxBounds: MAX_BOUNDS,
      minZoom: 2,
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-left');
    const showAircraft = () => {
      if (this.mapReady()) return;
      this.mapReady.set(true);
      this.frame = requestAnimationFrame(this.animate);
    };
    map.on('load', () => {
      try {
        map.fitBounds(BBOX, { padding: 32, animate: false });
      } catch (error) {
        console.error(error);
      }
      this.readBounds();
      showAircraft();
    });
    map.on('moveend', () => this.readBounds());
    this.map = map;
  }

  private focusHub(hub: HubFilter) {
    const map = this.map;
    if (!map) return;
    const duration = this.reduceMotion ? 0 : 600;
    if (hub === 'all') {
      map.fitBounds(BBOX, { padding: 32, duration });
      return;
    }
    const view = HUB_VIEW[hub];
    map.easeTo({ center: view.center, zoom: view.zoom, duration });
  }

  private readBounds() {
    const bounds = this.map?.getBounds();
    if (!bounds) return;
    this.bounds.set({
      west: bounds.getWest(),
      south: bounds.getSouth(),
      east: bounds.getEast(),
      north: bounds.getNorth(),
    });
  }

  private stamp(root: HTMLElement) {
    const host = this.mapHost()?.nativeElement;
    const attr = host
      ? [...host.attributes].map((item) => item.name).find((name) => name.startsWith('_ngcontent'))
      : undefined;
    if (!attr) return;
    root.setAttribute(attr, '');
    root.querySelectorAll('*').forEach((node) => node.setAttribute(attr, ''));
  }

  private syncMarkers(aircraft: LiveAircraft[], selectedId: string | null) {
    const map = this.map;
    const maplibregl = this.maplib;
    if (!map || !maplibregl) return;
    try {
      this.placeMarkers(map, maplibregl, aircraft, selectedId);
    } catch (error) {
      console.error(error);
    }
  }

  private placeMarkers(
    map: import('maplibre-gl').Map,
    maplibregl: typeof import('maplibre-gl'),
    aircraft: LiveAircraft[],
    selectedId: string | null,
  ) {
    const keep = new Set(aircraft.map((item) => item.icao24));
    for (const [id, marker] of this.markers) {
      if (keep.has(id)) continue;
      marker.remove();
      this.markers.delete(id);
    }
    const nowSec = Date.now() / 1000;
    const cap = this.snapshot()?.poll_interval_sec ?? 300;
    for (const item of aircraft) {
      const position = this.reduceMotion
        ? { latitude: item.latitude, longitude: item.longitude }
        : projectAircraft(item, nowSec, cap);
      const lngLat: [number, number] = [position.longitude, position.latitude];
      let marker = this.markers.get(item.icao24);
      if (!marker) {
        const button = document.createElement('button');
        button.type = 'button';
        button.innerHTML = PLANE_SVG;
        this.stamp(button);
        button.addEventListener('click', (event) => {
          event.stopPropagation();
          this.selectedId.set(item.icao24);
        });
        marker = new maplibregl.Marker({
          element: button,
          rotationAlignment: 'map',
          pitchAlignment: 'map',
        })
          .setLngLat(lngLat)
          .addTo(map);
        this.markers.set(item.icao24, marker);
      }
      const button = marker.getElement();
      const selected = item.icao24 === selectedId;
      button.className = `plane plane-${item.body_category}${selected ? ' is-selected' : ''}`;
      button.setAttribute(
        'aria-label',
        `${item.callsign ?? item.icao24}, ${BODY_LABEL[item.body_category]}`,
      );
      button.setAttribute('aria-pressed', selected ? 'true' : 'false');
      button.style.zIndex = selected ? '2' : '0';
      marker.setLngLat(lngLat);
      marker.setRotation(item.true_track_deg ?? 0);
    }
  }

  private readonly animate = () => {
    if (this.destroyed) return;
    this.frame = requestAnimationFrame(this.animate);
    const snap = this.snapshot();
    if (!snap || !this.mapReady() || this.reduceMotion) return;
    const nowSec = Date.now() / 1000;
    for (const item of this.visible()) {
      const marker = this.markers.get(item.icao24);
      if (!marker) continue;
      const position = projectAircraft(item, nowSec, snap.poll_interval_sec);
      marker.setLngLat([position.longitude, position.latitude]);
    }
  };
}

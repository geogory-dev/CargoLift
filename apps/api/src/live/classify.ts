import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { csvRecords } from './csv';

export const MAX_PAYLOAD_KG = 200_000;

export type BodyCategory = 'freighter' | 'belly' | 'unknown';

export interface TypeInfo {
  icaoType: string;
  bodyCategory: string;
}

export interface PayloadInfo {
  estimatedPayloadKg: number;
  payloadBasis: string;
  sourceDocument: string;
}

export interface Rules {
  freighterModel: RegExp;
  passengerModel: RegExp;
  freighterCapable: Set<string>;
  cargoPrefixes: Set<string>;
}

export interface ClassifyTables {
  types: Map<string, TypeInfo>;
  payloads: Map<string, PayloadInfo>;
  rules: Rules;
}

export interface Classification {
  bodyCategory: BodyCategory;
  estimatedPayloadKg: number | null;
  flags: string[];
}

function compilePattern(pattern: string): RegExp {
  const inline = /^\(\?([a-z]+)\)([\s\S]*)$/.exec(pattern);
  if (!inline) return new RegExp(pattern);
  const flags = (inline[1] ?? '').replace(/[^gimsuy]/g, '');
  return new RegExp(inline[2] ?? '', flags);
}

export function compileRules(raw: unknown): Rules {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('classification_rules.yaml did not contain a mapping');
  }
  const doc = raw as Record<string, unknown>;
  if (
    typeof doc.freighter_model_regex !== 'string' ||
    typeof doc.passenger_model_regex !== 'string'
  ) {
    throw new Error('classification regexes are missing');
  }
  const capable = Array.isArray(doc.freighter_capable_types)
    ? doc.freighter_capable_types
    : [];
  const operators = Array.isArray(doc.cargo_operators)
    ? doc.cargo_operators
    : [];
  return {
    freighterModel: compilePattern(doc.freighter_model_regex),
    passengerModel: compilePattern(doc.passenger_model_regex),
    freighterCapable: new Set(
      capable
        .filter((value): value is string => typeof value === 'string')
        .map((value) => value.toUpperCase()),
    ),
    cargoPrefixes: new Set(
      operators
        .map((item) => {
          if (!item || typeof item !== 'object' || !('prefix' in item)) {
            return '';
          }
          const prefix = (item as { prefix: unknown }).prefix;
          return typeof prefix === 'string' ? prefix.toUpperCase() : '';
        })
        .filter((prefix) => prefix.length > 0),
    ),
  };
}

export function loadTypes(csv: string): Map<string, TypeInfo> {
  const types = new Map<string, TypeInfo>();
  for (const row of csvRecords(csv)) {
    const code = (row.icao_type ?? '').trim().toUpperCase();
    if (!code) continue;
    types.set(code, {
      icaoType: code,
      bodyCategory: (row.body_category ?? '').trim(),
    });
  }
  return types;
}

export function loadPayloads(csv: string): Map<string, PayloadInfo> {
  const payloads = new Map<string, PayloadInfo>();
  for (const row of csvRecords(csv)) {
    const code = (row.icao_type ?? '').trim().toUpperCase();
    const category = (row.body_category ?? '').trim();
    const kg = Number(row.estimated_payload_kg);
    if (!code || !category || !Number.isFinite(kg)) continue;
    payloads.set(`${code}|${category}`, {
      estimatedPayloadKg: kg,
      payloadBasis: row.payload_basis ?? '',
      sourceDocument: row.source_document ?? '',
    });
  }
  return payloads;
}

export function loadClassifyTables(root: string): ClassifyTables {
  return {
    types: loadTypes(
      readFileSync(join(root, 'data', 'aircraft_types.csv'), 'utf8'),
    ),
    payloads: loadPayloads(
      readFileSync(join(root, 'data', 'payload_assumptions.csv'), 'utf8'),
    ),
    rules: compileRules(
      parse(
        readFileSync(join(root, 'data', 'classification_rules.yaml'), 'utf8'),
      ),
    ),
  };
}

export function callsignPrefix(
  callsign: string | null | undefined,
): string | null {
  if (!callsign) return null;
  const cleaned = callsign.trim().toUpperCase();
  if (cleaned.length < 3) return null;
  return cleaned.slice(0, 3);
}

/**
 * Same order as the pipeline: model markers, then a cargo callsign on a
 * freighter-capable type, then the type row. A missing citation stays null.
 */
export function classifyFlight(input: {
  icaoType: string | null;
  model: string | null;
  callsign: string | null;
  tables: ClassifyTables;
}): Classification {
  const code = (input.icaoType ?? '').trim().toUpperCase();
  const known = input.tables.types.get(code);
  if (!known) {
    return {
      bodyCategory: 'unknown',
      estimatedPayloadKg: null,
      flags: ['unknown_type'],
    };
  }
  const model = input.model ?? '';
  let category: string;
  if (model && input.tables.rules.freighterModel.test(model)) {
    category = 'freighter';
  } else if (model && input.tables.rules.passengerModel.test(model)) {
    category = 'belly';
  } else {
    const prefix = callsignPrefix(input.callsign);
    if (
      prefix &&
      input.tables.rules.cargoPrefixes.has(prefix) &&
      input.tables.rules.freighterCapable.has(code)
    ) {
      category = 'freighter';
    } else {
      category = known.bodyCategory;
    }
  }
  if (category !== 'freighter' && category !== 'belly') {
    return {
      bodyCategory: 'unknown',
      estimatedPayloadKg: null,
      flags: ['unknown_type'],
    };
  }
  const assumption = input.tables.payloads.get(`${code}|${category}`);
  if (!assumption) {
    return {
      bodyCategory: category,
      estimatedPayloadKg: null,
      flags: ['unsourced_payload'],
    };
  }
  if (
    assumption.estimatedPayloadKg < 0 ||
    assumption.estimatedPayloadKg > MAX_PAYLOAD_KG
  ) {
    return {
      bodyCategory: category,
      estimatedPayloadKg: null,
      flags: ['out_of_range'],
    };
  }
  return {
    bodyCategory: category,
    estimatedPayloadKg: assumption.estimatedPayloadKg,
    flags: [],
  };
}

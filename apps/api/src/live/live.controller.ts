import { Controller, Get, Header, MessageEvent, Sse } from '@nestjs/common';
import { Observable } from 'rxjs';
import { LiveService } from './live.service';

@Controller('live')
export class LiveController {
  constructor(private readonly live: LiveService) {}

  @Get('snapshot')
  @Header('Cache-Control', 'no-store')
  snapshot() {
    return this.live.current();
  }

  @Sse('stream')
  stream(): Observable<MessageEvent> {
    return new Observable((subscriber) => {
      const stop = this.live.subscribe((snapshot) => {
        subscriber.next({ data: snapshot });
      });
      const heartbeat = setInterval(() => {
        subscriber.next({ data: this.live.current() });
      }, 25_000);
      return () => {
        clearInterval(heartbeat);
        stop();
      };
    });
  }
}

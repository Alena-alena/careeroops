import { Controller, Get, HttpCode, Post } from '@nestjs/common';
import { RadarService } from './radar.service.js';

@Controller('radar')
export class RadarController {
  constructor(private readonly radar: RadarService) {}

  // "Sync all now": 202 with the new run, which goes on in the background;
  // poll GET /api/radar/latest for its result. 409 while a run is going.
  @Post('runs')
  @HttpCode(202)
  run() {
    return this.radar.start('manual');
  }

  // Sources just added: read them now, in the background, instead of at the
  // next run. 202; the Sources page shows each one's sync as it lands.
  @Post('new')
  @HttpCode(202)
  syncNew() {
    return this.radar.syncNew();
  }

  // The newest run, finished or not (null before the first one), and when
  // the schedule runs next (null with INGEST_CRON=off)
  @Get('latest')
  async latest() {
    return { run: await this.radar.latest(), nextAt: this.radar.nextAt() };
  }
}

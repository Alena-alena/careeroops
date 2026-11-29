import { Module } from '@nestjs/common';
import { RatesService } from './rates.service.js';

// Euro reference rates from the ECB, for converting a posting's pay to my
// currency at read time (M6)
@Module({
  providers: [RatesService],
  exports: [RatesService],
})
export class RatesModule {}

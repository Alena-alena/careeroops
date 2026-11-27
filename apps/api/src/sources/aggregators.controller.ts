import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import {
  KNOWN_AGGREGATORS,
  SUPPORTED_AGGREGATORS,
} from './aggregator-catalog.js';
import { AggregatorWishesRepository } from './aggregator-wishes.repository.js';

const wishBody = z.object({ name: z.string().trim().min(1).max(100) });
const requestBody = z.object({
  // A name or a link, as typed
  name: z.string().trim().min(1).max(200),
  why: z.string().trim().max(300).optional(),
});

// The Aggregators card: which aggregators the radar reads, the known ones it
// can't yet (and whether they're on my wishlist), and what I asked for
@Controller('aggregators')
export class AggregatorsController {
  constructor(private readonly wishes: AggregatorWishesRepository) {}

  @Get()
  async catalog() {
    const wishes = await this.wishes.list();
    const wished = new Set(wishes.map((w) => w.name.toLowerCase()));
    return {
      supported: SUPPORTED_AGGREGATORS,
      known: KNOWN_AGGREGATORS.map((a) => ({
        ...a,
        wished: wished.has(a.name.toLowerCase()),
      })),
      requests: wishes
        .filter((w) => w.kind === 'request')
        .map(({ name, why, createdAt }) => ({ name, why, createdAt })),
    };
  }

  // A known aggregator onto the wishlist; 400 for a name the catalog lacks
  // (that is a request)
  @Post('wishes')
  @HttpCode(204)
  async wish(@Body({ schema: wishBody }) body: z.infer<typeof wishBody>) {
    const known = KNOWN_AGGREGATORS.find(
      (a) => a.name.toLowerCase() === body.name.toLowerCase(),
    );
    if (!known) {
      throw new BadRequestException(`${body.name} is not a known aggregator`);
    }
    await this.wishes.add('known', known.name);
  }

  // An aggregator the catalog doesn't know, by name or link. A known one
  // asked for this way simply goes on the wishlist.
  @Post('requests')
  @HttpCode(204)
  async request(
    @Body({ schema: requestBody }) body: z.infer<typeof requestBody>,
  ) {
    const known = KNOWN_AGGREGATORS.find(
      (a) =>
        a.name.toLowerCase() === body.name.toLowerCase() ||
        body.name.toLowerCase().includes(a.host),
    );
    if (known) return this.wishes.add('known', known.name);
    await this.wishes.add('request', requestName(body.name), body.why ?? null);
  }
}

// A link is kept as its bare host, so 'https://www.startup.jobs/' and
// 'startup.jobs' are one request; a plain name stays as typed
function requestName(text: string): string {
  if (/\s/.test(text) || !text.includes('.')) return text;
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
    return url.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return text;
  }
}

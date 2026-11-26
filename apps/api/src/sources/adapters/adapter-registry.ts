import { Inject, Injectable } from '@nestjs/common';
import type { Provider } from '../board-link.js';
import type { SourceAdapter } from './source-adapter.js';

export const SOURCE_ADAPTERS = Symbol('SOURCE_ADAPTERS');

// Picks the adapter for a provider. A provider with no adapter here is
// "unsupported": adding Lever in M7 is one line in SourcesModule.
@Injectable()
export class AdapterRegistry {
  private readonly byProvider: Map<Provider, SourceAdapter>;

  constructor(@Inject(SOURCE_ADAPTERS) adapters: SourceAdapter[]) {
    this.byProvider = new Map(adapters.map((a) => [a.provider, a]));
  }

  get(provider: Provider): SourceAdapter | null {
    return this.byProvider.get(provider) ?? null;
  }
}

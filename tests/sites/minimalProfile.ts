// A made-up park with only the fields a minimal profile carries: the shape a park added by the mound
// research gets before anyone writes a full profile for it.
import { RAW, type RawData } from '../../src/sites/registry';

export const MIN = {
  site_id: 'US-900', slug: 'example-mounds', name: 'Example Mounds',
  location: { locality: 'Exampleton', state: 'XX', country: 'US', precision: 'approximate municipal anchor; not archaeological coordinates' },
  classification: 'Example mound group', culture: 'Example culture', occupation_period: 'c. 1000 CE',
  timeline: [], lidar_research: [], media: { candidates: [] }, source_ids_for_overview: [],
  sources: [{ source_id: 'S1', title: 'Example park', url: 'https://example.org', category: 'official_site' }],
};

export const withMinimal = (): RawData => ({
  ...RAW,
  profiles: { ...RAW.profiles, sites: [...RAW.profiles.sites, MIN] },
  geojson: { ...RAW.geojson, features: [...RAW.geojson.features, { id: 'US-900', geometry: { type: 'Point' as const, coordinates: [-98.8, 12.3] as [number, number] }, properties: { site_id: 'US-900' } }] },
  csvRows: [...RAW.csvRows, { site_id: 'US-900' }],
} as never);

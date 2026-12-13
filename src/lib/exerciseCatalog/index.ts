/**
 * Exercise catalogue, body map aggregation and package caps.
 *
 * Read this module from three places only:
 *   - the map screen, for `aggregateMuscleFocus` and `muscleAccessView`;
 *   - the reference screen, for `reviewedForMuscle` and the angle grouping;
 *   - the admin review flow, for `buildCatalog` issues and `reviewEntry`.
 *
 * It has no React, no Firebase and no DOM dependency, so the server can run the same
 * aggregation for a bot reply without loading the client bundle.
 */
export * from './taxonomy.js';
export * from './types.js';
export * from './catalog.js';
export * from './aggregate.js';
export * from './records.js';
export * from './access.js';
export * from './reference.js';
export { SEED_CATALOG, SEED_UNCOVERED_MUSCLES } from './catalog.seed.js';
export { SAMPLE_VIDEOS } from './sampleVideos.js';

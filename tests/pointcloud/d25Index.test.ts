import { blockCrs, hasTile, tileCount, tileUrl } from '../../src/pointcloud/d25Index';

const URL_BASE = 'https://rockyweb.usgs.gov/vdelivery/Datasets/Staged/Elevation/LPC/Projects/OK_ArkansasCacheLCimarron_D25';

test('the coverage table holds every published tile, block by block', () => {
  expect(tileCount()).toBe(78730);
  expect([1, 2, 3, 4, 5, 6].map((b) => tileCount(b))).toEqual([17599, 13729, 6920, 13666, 10525, 16291]);
});

test('hasTile is true for a published tile and false for anything else', () => {
  expect(hasTile({ block: 3, x: 2748000, y: 282000 })).toBe(true);
  expect(hasTile({ block: 4, x: 2748000, y: 282000 })).toBe(false);
  expect(hasTile({ block: 3, x: 2748001, y: 282000 })).toBe(false);
  expect(hasTile({ block: 7, x: 2748000, y: 282000 })).toBe(false);
  expect(hasTile({ block: 0, x: 2748000, y: 282000 })).toBe(false);
  expect(hasTile({ block: 3.5, x: 2748000, y: 282000 })).toBe(false);
  expect(hasTile({ block: 3, x: NaN, y: 282000 })).toBe(false);
  expect(hasTile({ block: 3, x: 2748000, y: Infinity })).toBe(false);
});

test('tileUrl names the one USGS file for a tile', () => {
  expect(tileUrl({ block: 3, x: 2748000, y: 282000 })).toBe(
    `${URL_BASE}/OK_ARCacheLCimarron_3_D25/LAZ/USGS_LPC_OK_ArkansasCacheLCimarron_D25_2748000_282000.laz`,
  );
});

test('blocks 1 to 4 are Oklahoma North and 5 and 6 Oklahoma South', () => {
  expect(blockCrs(3)).toBe('north');
  expect(blockCrs(5)).toBe('south');
});

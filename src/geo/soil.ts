/** USDA Soil Data Access: tabular SQL over SSURGO. */
export const SDA_URL = 'https://sdmdataaccess.nrcs.usda.gov/Tabular/post.rest';

export interface Soil { name: string; drainage: string; order: string }
export type SoilResult = { data: Soil } | { error: 'not-found' | 'offline' };

/** The SSURGO map unit at a point and its largest major component. Never throws. */
export async function soilAt(lat: number, lng: number, fetcher: typeof fetch = fetch): Promise<SoilResult> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return { error: 'not-found' };
  const point = `POINT(${lng} ${lat})`;
  const query = `SELECT TOP 1 mu.muname, c.drainagecl, c.taxorder FROM mapunit mu
    INNER JOIN component c ON c.mukey = mu.mukey AND c.majcompflag = 'Yes'
    WHERE mu.mukey IN (SELECT * FROM SDA_Get_Mukey_from_intersection_with_WktWgs84('${point}'))
    ORDER BY c.comppct_r DESC`;
  try {
    const res = await fetcher(SDA_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query, format: 'JSON+COLUMNNAME' }) });
    if (!res.ok) return { error: 'not-found' };
    const t = ((await res.json()) as { Table?: (string | null)[][] }).Table;
    if (!t || t.length < 2) return { error: 'not-found' };
    const [head, row] = t;
    const col = (n: string) => row[head.indexOf(n)] ?? '';
    return { data: { name: col('muname'), drainage: col('drainagecl'), order: col('taxorder') } };
  } catch {
    return { error: 'offline' };
  }
}

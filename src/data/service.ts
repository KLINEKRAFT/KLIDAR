import type { SupabaseClient } from '@supabase/supabase-js';
import { getClient } from './supabase';
import { listSites, addSites, updateSite, deleteSite, type KnownSite, type NewSite, type Result } from './knownSites';
import type { AppState, Store } from '../state/store';

/** Everything the UI needs from Supabase, so screens can be tested with a fake. */
export interface SitesService {
  configured: boolean;
  /** Signed-in email, or null. */
  session(): Promise<string | null>;
  /** Sign in inside the app (email links open in the browser, not the home-screen app). */
  signIn(email: string, password: string): Promise<Result<null>>;
  signOut(): Promise<void>;
  list(): Promise<Result<KnownSite[]>>;
  add(sites: NewSite[]): Promise<Result<KnownSite[]>>;
  update(id: string, patch: Partial<NewSite>): Promise<Result<KnownSite[]>>;
  remove(id: string): Promise<Result<null>>;
}

export function createSitesService(client: SupabaseClient | null = getClient()): SitesService {
  return {
    configured: !!client,
    async session() {
      if (!client) return null;
      const { data } = await client.auth.getSession();
      return data.session?.user.email ?? null;
    },
    async signIn(email, password) {
      if (!client) return { error: 'offline' };
      try {
        const { error } = await client.auth.signInWithPassword({ email, password });
        return error ? { error: error.message } : { data: null };
      } catch {
        return { error: 'offline' };
      }
    },
    async signOut() { await client?.auth.signOut(); },
    list: () => listSites(client),
    add: (s) => addSites(client, s),
    update: (id, p) => updateSite(client, id, p),
    remove: (id) => deleteSite(client, id),
  };
}

/** Reload the signed-in account and known sites into the store. */
export async function refreshSites(store: Store<AppState>, svc: SitesService): Promise<void> {
  const email = await svc.session();
  if (!email) { store.set({ account: null, knownSites: [] }); return; }
  const r = await svc.list();
  store.set({ account: { email }, knownSites: 'data' in r ? r.data : store.get().knownSites });
}

let shared: SitesService | undefined;
export const defaultService = () => (shared ??= createSitesService());

import { refreshFinds, FINDS_COPY_KEY } from '../../src/notebook/sync';
import { createStore, initialState, type AppState } from '../../src/state/store';
import { fakeFinds, mkFind } from '../notebook/fakeFinds';

beforeEach(() => localStorage.clear());

test('a fresh notebook is copied to this phone, and used when the server cannot be reached', async () => {
  const store = createStore<AppState>({ ...initialState(), account: { email: 'c@x' } });
  await refreshFinds(store, fakeFinds({}, [mkFind()]));
  expect(JSON.parse(localStorage.getItem(FINDS_COPY_KEY)!)).toHaveLength(1);
  store.set({ finds: [] });
  await refreshFinds(store, fakeFinds({ list: vi.fn(async () => ({ error: 'offline' })) }));
  expect(store.get().finds.map((f) => f.id)).toEqual(['f1']);
});

test('signing out removes the copy', async () => {
  localStorage.setItem(FINDS_COPY_KEY, JSON.stringify([mkFind()]));
  const store = createStore<AppState>(initialState());
  await refreshFinds(store, fakeFinds());
  expect(localStorage.getItem(FINDS_COPY_KEY)).toBeNull();
  expect(store.get().finds).toEqual([]);
});

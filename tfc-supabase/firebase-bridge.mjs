/**
 * Staging-only Firebase -> Supabase client bridge.
 *
 * This file is deliberately not loaded by the production website.
 * Pass an already initialized Firebase Auth instance and a pinned
 * @supabase/supabase-js createClient() import from the future app bundle.
 * Firebase JWT custom claims must include { role: "authenticated" }.
 * Admin claim tfc_role=admin MUST be assigned using Firebase Admin SDK.
 */
export function createTfcSupabaseClient({
  createClient, firebaseAuth, supabaseUrl, supabasePublishableKey
}) {
  if (typeof createClient !== 'function') throw new Error('Supabase SDK is required');
  if (!firebaseAuth || typeof firebaseAuth.onAuthStateChanged !== 'function') {
    throw new Error('Firebase Auth is not initialized');
  }
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(supabaseUrl || '')) {
    throw new Error('A dedicated TFC Supabase project URL is required');
  }
  if (!supabasePublishableKey) throw new Error('Supabase publishable key is required');
  return createClient(supabaseUrl, supabasePublishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    accessToken: async () => {
      const user = firebaseAuth.currentUser;
      return user ? await user.getIdToken(false) : null;
    }
  });
}

/**
 * Resolve Firebase initialization before making a Supabase request.
 * Avoid a race between refreshing the page and restoring Firebase session.
 */
export function waitForFirebaseUser(auth) {
  return new Promise((resolve,reject) => {
    if (!auth || typeof auth.onAuthStateChanged !== 'function') {
      reject(new Error('Firebase Auth is unavailable')); return;
    }
    const unsubscribe = auth.onAuthStateChanged(user => {
      unsubscribe();
      resolve(user || null);
    }, error => {
      unsubscribe();
      reject(error);
    });
  });
}

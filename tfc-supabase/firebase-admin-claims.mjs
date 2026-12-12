/**
 * SERVER-ONLY Firebase Admin SDK helpers for the TFC Supabase integration.
 * NEVER import into browser bundles or run using a service-account JSON in the frontend.
 * Requires initialized firebase-admin/app and firebase-admin/auth, provided by a
 * trusted Firebase Cloud Function / backend with appropriate IAM permissions.
 * This does NOT run automatically when committed to GitHub.
 */
export async function provisionAuthenticatedClaim(firebaseAdminAuth, uid) {
  if (!firebaseAdminAuth || typeof firebaseAdminAuth.getUser !== 'function') {
    throw new Error('Trusted Firebase Admin Auth instance required');
  }
  if (typeof uid !== 'string' || !uid.trim()) throw new Error('Firebase UID required');
  const user = await firebaseAdminAuth.getUser(uid);
  const existing = user.customClaims ?? {};
  const claims = { ...existing, role: 'authenticated' };
  // Do not silently remove an existing server-assigned admin role.
  await firebaseAdminAuth.setCustomUserClaims(uid, claims);
  // Client must subsequently refresh getIdToken(true) to see new role claim.
  return { uid, claimUpdated: true };
}

/**
 * Intentionally NO publicly callable function to assign tfc_role='admin'.
 * Admin enrollment requires a separate reviewed staff-authorization workflow.
 * Never grant admin from user-submitted email addresses or client metadata.
 */

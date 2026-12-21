/** Current policy: cash is retired for new orders. Historical debt/refund records remain.
 * Only non-production fixture tests may explicitly enable the legacy cash flow.
 */
export function legacyCashFixtureEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV !== 'production' && env.TRAKSOS_LEGACY_CASH_FIXTURES === '1';
}

/** The hosted test shop requires the independent sandbox AND mock providers.
 * Neither a restored setting nor a development fixture opens the public shop.
 */
export function sandboxShopEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.TRAKSOS_SANDBOX_SHOP === 'true' && isolatedSandboxMockEnabled(env);
}

export function shopFixtureEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return sandboxShopEnabled(env) || (env.NODE_ENV !== 'production' && env.TRAKSOS_SHOP_FIXTURES === '1');
}

/** Legacy non-production E2E only: no live bank has been connected.
 * Production and the real sandbox MUST NEVER accept mock money as paid.
 */
/** Dedicated sandbox uses a separate DB and synthetic accounts. Its demo
 * payments must be explicitly enabled; production must NEVER inherit them.
 */
export function isolatedSandboxMockEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.SANDBOX_INSTANCE === 'true' &&
    env.TRAKSOS_SANDBOX_MOCK_CHECKOUT === 'true' &&
    env.PAYMENT_PROVIDER === 'mock' &&
    env.SMS_PROVIDER === 'log' && env.PUSH_PROVIDER === 'log';
}
export function mockCheckoutFixtureEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.NODE_ENV !== 'production' && env.TRAKSOS_PAYMENT_FIXTURES === '1') ||
    isolatedSandboxMockEnabled(env);
}

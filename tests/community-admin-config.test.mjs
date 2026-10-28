import { describe, expect, it } from 'vitest';
import { buildAdminSyncScript, parsePrivateAdminIds } from '../scripts/community-admin-config.mjs';

describe('private community administrator configuration', () => {
  it('accepts exactly two immutable main-site IDs', () => {
    expect(parsePrivateAdminIds('COMMUNITY_ADMIN_MAIN_IDS=first-id,second_id\n')).toEqual(['first-id', 'second_id']);
  });

  it.each([
    '',
    'COMMUNITY_ADMIN_MAIN_IDS=\n',
    'COMMUNITY_ADMIN_MAIN_IDS=one\nCOMMUNITY_ADMIN_MAIN_IDS=two\n',
    'COMMUNITY_ADMIN_MAIN_IDS=one,two,one\n',
    'COMMUNITY_ADMIN_MAIN_IDS=bad id\n'
  ])('rejects an empty, duplicated or malformed private list', text => {
    expect(() => parsePrivateAdminIds(text)).toThrow();
  });

  it('builds a remote sync step without placing IDs in the SSH command line', () => {
    const script = buildAdminSyncScript(['allowed-one', 'allowed-two'], 'abcdef1');
    expect(script).toContain('admin-bindings-before-abcdef1');
    expect(script).toContain('os.chmod(snapshot, 0o600)');
    expect(script).toContain('Community administrator bindings synchronized');
    expect(script).toContain('ids = json.loads(');
    expect(script).toContain('allowed-one');
    expect(script).toContain('allowed-two');
  });
});

import { describe, expect, it } from 'vitest';
import '../../src/index';
import { createApi, install, version } from '../../src/api';

describe('public API scaffold', () => {
  it('installs window.wfl on import', () => {
    expect(window.wfl).toBeDefined();
    expect(window.wfl?.version).toBe(version);
  });

  it('exposes a SemVer version string', () => {
    expect(version).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('starts with no instances', () => {
    const api = createApi();
    expect(api.instances.size).toBe(0);
    expect(api.get('products')).toBeUndefined();
  });

  it('init resolves without markup', async () => {
    await expect(createApi().init()).resolves.toBeUndefined();
  });

  it('does not replace an existing window.wfl', () => {
    const first = window.wfl;
    expect(install(window)).toBe(first);
  });
});

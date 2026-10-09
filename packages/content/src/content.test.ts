import { describe, expect, it } from 'vitest';
import { parseCampaign, sampleCampaign } from './index';

describe('sample campaign', () => {
  it('passes schema validation', () => {
    expect(() => parseCampaign(sampleCampaign)).not.toThrow();
  });

  it('battle maps have room for a full party and every monster', () => {
    for (const enc of Object.values(sampleCampaign.encounters)) {
      const map = sampleCampaign.maps[enc.battleMapId];
      expect(map?.deploy.length).toBeGreaterThanOrEqual(4);
      expect(map?.enemySpawns.length).toBeGreaterThanOrEqual(enc.monsters.length);
    }
  });

  it('rejects dangling references', () => {
    const broken = { ...sampleCampaign, startMapId: 'nowhere' };
    expect(() => parseCampaign(broken)).toThrow(/start map/);
  });
});

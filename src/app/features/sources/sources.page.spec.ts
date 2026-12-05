import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ApiClient } from '../../core/api/api.client';
import { ApiError } from '../../core/api/api-error';
import type { HealthResponse, SourcesResponse } from '../../core/api/contract';
import { SourcesPage } from './sources.page';

const SOURCES: SourcesResponse = {
  corpus: {
    name: 'nestjs-docs',
    title: 'NestJS documentation (subset)',
    license: 'MIT',
    licenseUrl: 'https://github.com/nestjs/docs.nestjs.com/blob/master/LICENSE',
    attribution: 'Copyright (c) the NestJS contributors. Used under the MIT License.',
    upstreamUrl: 'https://github.com/nestjs/docs.nestjs.com',
    upstreamCommit: '0000000000000000000000000000000000000000',
    builtAt: '2026-12-04T12:00:00.000Z',
  },
  sources: [
    { id: 'guards', title: 'Guards', url: 'https://docs.nestjs.com/guards', chunkCount: 9 },
    { id: 'evil', title: 'Evil', url: 'javascript:alert(1)', chunkCount: 1 },
  ],
};

function setup(api: Partial<ApiClient>) {
  TestBed.configureTestingModule({
    providers: [provideRouter([]), { provide: ApiClient, useValue: api }],
  });
  const fixture = TestBed.createComponent(SourcesPage);
  return { fixture, root: fixture.nativeElement as HTMLElement };
}

describe('SourcesPage', () => {
  it('shows licence, attribution, snapshot and the page list', async () => {
    const health = { llmMode: 'fake' } as HealthResponse;
    const { fixture, root } = setup({
      sources: () => Promise.resolve(SOURCES),
      health: () => Promise.resolve(health),
    });
    await fixture.whenStable();

    expect(root.querySelector('h2')?.textContent).toBe('NestJS documentation (subset)');
    expect(root.textContent).toContain('Used under the MIT License.');
    expect(root.querySelector('.facts a')?.getAttribute('href')).toContain('github.com/nestjs');
    expect(root.textContent).toContain('Stub (canned answers)');
    expect(root.querySelectorAll('.pages li')).toHaveLength(2);
  });

  it('never links a non-https URL', async () => {
    const { fixture, root } = setup({
      sources: () => Promise.resolve(SOURCES),
      health: () => Promise.reject(new Error('down')),
    });
    await fixture.whenStable();

    const links = Array.from(root.querySelectorAll('.pages a')).map((a) => a.getAttribute('href'));
    expect(links).toEqual(['https://docs.nestjs.com/guards']);
    expect(root.textContent).toContain('Evil');
  });

  it('shows an error with a retry that reloads', async () => {
    const sources = vi
      .fn<() => Promise<SourcesResponse>>()
      .mockRejectedValueOnce(ApiError.client('network_error'))
      .mockResolvedValueOnce(SOURCES);
    const { fixture, root } = setup({
      sources,
      health: () => Promise.resolve({ llmMode: 'live' } as HealthResponse),
    });
    await fixture.whenStable();

    expect(root.querySelector('[role="alert"] .notice__title')?.textContent).toBe(
      'Cannot reach the server',
    );
    root.querySelector<HTMLButtonElement>('[role="alert"] button')?.click();
    await fixture.whenStable();
    await fixture.whenStable();

    expect(root.querySelector('[role="alert"]')).toBeNull();
    expect(root.querySelector('h2')?.textContent).toBe('NestJS documentation (subset)');
  });
});

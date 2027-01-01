import { RequesterFn } from '@gitbeaker/requester-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ContainerRegistry } from '../../../src';
import { RequestHelper } from '../../../src/infrastructure';

vi.mock('../../../src/infrastructure/RequestHelper', async () => {
  const mock = await vi.importActual('../../__mocks__/RequestHelper');
  return (mock as any).default;
});

let service: ContainerRegistry;

beforeEach(() => {
  service = new ContainerRegistry({
    requesterFn: vi.fn<RequesterFn>(),
    token: 'abcdefg',
  });
});

describe('ContainerRegistry.allRepositories', () => {
  it('should request GET /projects/:id/registry/repositories', async () => {
    await service.allRepositories({ projectId: 1 });

    expect(RequestHelper.get()).toHaveBeenCalledWith(service, 'projects/1/registry/repositories', {
      maxPages: undefined,
      searchParams: {},
      showExpanded: undefined,
      sudo: undefined,
    });
  });
});

describe('ContainerRegistry.allTags', () => {
  it('should request GET /projects/:id/registry/repositories/:id/tags', async () => {
    await service.allTags(1, 2);

    expect(RequestHelper.get()).toHaveBeenCalledWith(
      service,
      'projects/1/registry/repositories/2/tags',
      { maxPages: undefined, searchParams: {}, showExpanded: undefined, sudo: undefined },
    );
  });
});

describe('ContainerRegistry.removeRepository', () => {
  it('should request DELETE /projects/:id/registry/repositories/:id', async () => {
    await service.removeRepository(1, 2);

    expect(RequestHelper.del()).toHaveBeenCalledWith(
      service,
      'projects/1/registry/repositories/2',
      { showExpanded: undefined, sudo: undefined },
    );
  });
});

describe('ContainerRegistry.removeTag', () => {
  it('should request DELETE /projects/:id/registry/repositories/:id/tags/:id', async () => {
    await service.removeTag(1, 2, 'name');

    expect(RequestHelper.del()).toHaveBeenCalledWith(
      service,
      'projects/1/registry/repositories/2/tags/name',
      { showExpanded: undefined, sudo: undefined },
    );
  });

  it('should reject an empty tag name before making a request', () => {
    vi.clearAllMocks();

    expect(() => service.removeTag(1, 2, '')).toThrow('Missing required argument: tagName');
    expect(RequestHelper.del()).not.toHaveBeenCalled();
  });
});

describe('ContainerRegistry.removeTags', () => {
  it('should request DELETE /projects/:id/registry/repositories/:id/tags', async () => {
    await service.removeTags(1, 2, 'name');

    expect(RequestHelper.del()).toHaveBeenCalledWith(
      service,
      'projects/1/registry/repositories/2/tags',
      { body: { nameRegexDelete: 'name' }, showExpanded: undefined, sudo: undefined },
    );
  });
});

describe('ContainerRegistry.showRepository', () => {
  it('should request GET /registry/repositories/:id', async () => {
    await service.showRepository(2);

    expect(RequestHelper.get()).toHaveBeenCalledWith(service, 'registry/repositories/2', {
      showExpanded: undefined,
      sudo: undefined,
      maxPages: undefined,
      searchParams: {},
    });
  });
});

describe('ContainerRegistry.showTag', () => {
  it('should request GET /projects/:id/registry/repositories/:id/tags/:id', async () => {
    await service.showTag(1, 2, 'name');

    expect(RequestHelper.get()).toHaveBeenCalledWith(
      service,
      'projects/1/registry/repositories/2/tags/name',
      { showExpanded: undefined, sudo: undefined },
    );
  });

  it('should reject an empty tag name before making a request', () => {
    vi.clearAllMocks();

    expect(() => service.showTag(1, 2, '')).toThrow('Missing required argument: tagName');
    expect(RequestHelper.get()).not.toHaveBeenCalled();
  });
});

describe('ContainerRegistry.editRegistryVisibility', () => {
  it('should request PUT /projects/:id', async () => {
    await service.editRegistryVisibility(1, { containerRegistryAccessLevel: 'private' });

    expect(RequestHelper.put()).toHaveBeenCalledWith(service, 'projects/1', {
      body: { containerRegistryAccessLevel: 'private' },
      showExpanded: undefined,
      sudo: undefined,
    });
  });

  it('should send empty body without options', async () => {
    await service.editRegistryVisibility(1);

    expect(RequestHelper.put()).toHaveBeenLastCalledWith(service, 'projects/1', {
      body: {},
      showExpanded: undefined,
      sudo: undefined,
    });
  });
});

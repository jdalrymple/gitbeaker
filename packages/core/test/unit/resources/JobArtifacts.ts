import { RequesterFn } from '@gitbeaker/requester-utils';
import { beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';

import { JobArtifacts } from '../../../src';
import { RequestHelper } from '../../../src/infrastructure';

vi.mock('../../../src/infrastructure/RequestHelper', async () => {
  const mock = await vi.importActual('../../__mocks__/RequestHelper');
  return (mock as any).default;
});

let service: JobArtifacts;

beforeEach(() => {
  service = new JobArtifacts({
    requesterFn: vi.fn<RequesterFn>(),
    token: 'abcdefg',
  });
});

describe('JobArtifacts.downloadArchive', () => {
  it('should throw an error if require parameters are not present', () => {
    expect(() => service.downloadArchive(1)).toThrow(
      'Missing required argument. Please supply a jobId or job and ref in the options parameter.',
    );
  });

  it('should request GET /projects/:id/jobs/:job_id/artifacts, getting the job’s artifacts zipped archive of a project via private token', async () => {
    await service.downloadArchive(1, { jobId: 43 });

    expect(RequestHelper.get()).toHaveBeenCalledWith(service, `projects/1/jobs/43/artifacts`, {
      searchParams: {},
      showExpanded: undefined,
      sudo: undefined,
    });
  });

  it('should request GET /projects/:id/jobs/:job_id/artifacts, getting the job’s artifacts zipped archive of a project via jobToken parameter', async () => {
    await service.downloadArchive(1, { jobId: 43, jobToken: 'token' });

    expect(RequestHelper.get()).toHaveBeenCalledWith(service, `projects/1/jobs/43/artifacts`, {
      searchParams: {
        jobToken: 'token',
      },
      showExpanded: undefined,
      sudo: undefined,
    });
  });

  it('should request GET /projects/:id/jobs/artifacts/:ref/download?job=:name getting the job’s artifacts zipped archive from the latest successful pipeline via private token', async () => {
    await service.downloadArchive(1, { job: 'job1', ref: 'ref1' });

    expect(RequestHelper.get()).toHaveBeenLastCalledWith(
      service,
      `projects/1/jobs/artifacts/ref1/download`,
      {
        searchParams: { job: 'job1' },
        showExpanded: undefined,
        sudo: undefined,
      },
    );
  });

  it('should request GET /projects/:id/jobs/artifacts/:ref/download?job=:name getting the job’s artifacts zipped archive from the latest successful pipeline via jobToken parameter', async () => {
    await service.downloadArchive(1, { job: 'job1', ref: 'ref1', jobToken: 'token' });

    expect(RequestHelper.get()).toHaveBeenLastCalledWith(
      service,
      `projects/1/jobs/artifacts/ref1/download`,
      {
        searchParams: {
          job: 'job1',
          jobToken: 'token',
        },
        showExpanded: undefined,
        sudo: undefined,
      },
    );
  });

  it('should request GET /projects/:id/jobs/:job_id/artifacts/:artifact_path, getting a single artifact file from a job with a specified ID from inside the job artifacts zipped archive via private token', async () => {
    await service.downloadArchive(1, { jobId: 43, artifactPath: 'path' });

    expect(RequestHelper.get()).toHaveBeenLastCalledWith(
      service,
      `projects/1/jobs/43/artifacts/path`,
      {
        searchParams: {},
        showExpanded: undefined,
        sudo: undefined,
      },
    );
  });

  it('should request GET /projects/:id/jobs/:job_id/artifacts, getting a single artifact file from a job with a specified ID from inside the job’s artifacts zipped archive via jobToken parameter', async () => {
    await service.downloadArchive(1, { jobId: 43, jobToken: 'token', artifactPath: 'path' });

    expect(RequestHelper.get()).toHaveBeenLastCalledWith(
      service,
      `projects/1/jobs/43/artifacts/path`,
      {
        searchParams: {
          jobToken: 'token',
        },
        showExpanded: undefined,
        sudo: undefined,
      },
    );
  });

  it('should request GET /projects/:id/jobs/artifacts/:id/:ref/raw/path?job=:job  getting a single artifact file for a specific job of the latest successful pipeline via private token', async () => {
    await service.downloadArchive(1, { job: 'job1', ref: 'ref1', artifactPath: 'path' });

    expect(RequestHelper.get()).toHaveBeenLastCalledWith(
      service,
      `projects/1/jobs/artifacts/ref1/raw/path`,
      {
        searchParams: { job: 'job1' },
        showExpanded: undefined,
        sudo: undefined,
      },
    );
  });

  it('should request GET /projects/:id/jobs/artifacts/:id/ref/:ref/raw/path?job=:name  getting a single artifact file for a specific job of the latest successful pipeline via job token', async () => {
    await service.downloadArchive(1, {
      job: 'job1',
      ref: 'ref1',
      artifactPath: 'path',
      jobToken: 'token',
    });

    expect(RequestHelper.get()).toHaveBeenLastCalledWith(
      service,
      `projects/1/jobs/artifacts/ref1/raw/path`,
      {
        searchParams: {
          job: 'job1',
          jobToken: 'token',
        },
        showExpanded: undefined,
        sudo: undefined,
      },
    );
  });

  it('should request GET /projects/:id/jobs/artifacts/:ref/download?job=:name&search_recent_successful_pipelines=true when searchRecentSuccessfulPipelines is true', async () => {
    await service.downloadArchive(1, {
      job: 'job1',
      ref: 'ref1',
      searchRecentSuccessfulPipelines: true,
    });

    expect(RequestHelper.get()).toHaveBeenLastCalledWith(
      service,
      `projects/1/jobs/artifacts/ref1/download`,
      {
        searchParams: {
          job: 'job1',
          searchRecentSuccessfulPipelines: true,
        },
        showExpanded: undefined,
        sudo: undefined,
      },
    );
  });

  it('should request GET /projects/:id/jobs/artifacts/:ref/raw/:artifact_path?job=:name&search_recent_successful_pipelines=true when searchRecentSuccessfulPipelines is true with artifactPath', async () => {
    await service.downloadArchive(1, {
      job: 'job1',
      ref: 'ref1',
      artifactPath: 'path',
      searchRecentSuccessfulPipelines: true,
    });

    expect(RequestHelper.get()).toHaveBeenCalledWith(
      service,
      `projects/1/jobs/artifacts/ref1/raw/path`,
      {
        searchParams: {
          job: 'job1',
          searchRecentSuccessfulPipelines: true,
        },
        showExpanded: undefined,
        sudo: undefined,
      },
    );
  });

  it('should request GET /projects/:id/jobs/artifacts/:ref/raw/:artifact_path?job=:name&search_recent_successful_pipelines=true with artifactPath via job token', async () => {
    await service.downloadArchive(1, {
      job: 'job1',
      ref: 'ref1',
      artifactPath: 'path',
      jobToken: 'token',
      searchRecentSuccessfulPipelines: true,
    });

    expect(RequestHelper.get()).toHaveBeenCalledWith(
      service,
      `projects/1/jobs/artifacts/ref1/raw/path`,
      {
        searchParams: {
          job: 'job1',
          jobToken: 'token',
          searchRecentSuccessfulPipelines: true,
        },
        showExpanded: undefined,
        sudo: undefined,
      },
    );
  });

  it('should pass asStream to the request helper instead of sending it as a search param', async () => {
    await service.downloadArchive(1, { jobId: 43, artifactPath: 'path', asStream: true });

    expect(RequestHelper.get()).toHaveBeenLastCalledWith(
      service,
      `projects/1/jobs/43/artifacts/path`,
      {
        asStream: true,
        searchParams: {},
        showExpanded: undefined,
        sudo: undefined,
      },
    );
  });

  it('should type the response as a ReadableStream only when asStream is true', () => {
    expectTypeOf(
      service.downloadArchive(1, { jobId: 43, asStream: true }),
    ).resolves.toEqualTypeOf<ReadableStream>();
    expectTypeOf(service.downloadArchive(1, { jobId: 43 })).resolves.toEqualTypeOf<Blob>();
  });

  it('should pass asStream to the request helper when downloading by job name and ref', async () => {
    await service.downloadArchive(1, {
      job: 'job1',
      ref: 'ref1',
      jobToken: 'token',
      asStream: true,
    });

    expect(RequestHelper.get()).toHaveBeenLastCalledWith(
      service,
      `projects/1/jobs/artifacts/ref1/download`,
      {
        asStream: true,
        searchParams: {
          job: 'job1',
          jobToken: 'token',
        },
        showExpanded: undefined,
        sudo: undefined,
      },
    );
  });
});

describe('JobArtifacts.keep', () => {
  it('should request POST /projects/:id/jobs/:id/artifacts/keep', async () => {
    await service.keep(1, 2);

    expect(RequestHelper.post()).toHaveBeenCalledWith(service, 'projects/1/jobs/2/artifacts/keep', {
      showExpanded: undefined,
      sudo: undefined,
    });
  });
});

describe('JobArtifacts.remove', () => {
  it('should request DELETE /projects/:id/artifacts', async () => {
    await service.remove(1);

    expect(RequestHelper.del()).toHaveBeenLastCalledWith(service, 'projects/1/artifacts', {
      showExpanded: undefined,
      sudo: undefined,
    });
  });

  it('should request DELETE /projects/:id/jobs/:id/artifacts', async () => {
    await service.remove(1, { jobId: 2 });

    expect(RequestHelper.del()).toHaveBeenLastCalledWith(service, 'projects/1/jobs/2/artifacts', {
      showExpanded: undefined,
      sudo: undefined,
    });
  });
});

describe('JobArtifacts.all', () => {
  it('should request GET /projects/:id/jobs/:id/artifacts/tree', async () => {
    await service.all(1, 2, { path: 'a/b', recursive: true, jobToken: 'tok', maxPages: 2 });

    expect(RequestHelper.get()).toHaveBeenCalledWith(service, 'projects/1/jobs/2/artifacts/tree', {
      sudo: undefined,
      showExpanded: undefined,
      maxPages: 2,
      searchParams: { path: 'a/b', recursive: true, jobToken: 'tok' },
    });
  });
});

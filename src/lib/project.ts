import pkg from '../../package.json';
import type { ProjectMeta } from '@/types';

const repository = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository.url;

export const PROJECT: ProjectMeta = {
  name: pkg.name,
  version: pkg.version,
  description: pkg.description,
  license: pkg.license,
  repository: repository.replace(/^git\+/, '').replace(/\.git$/, ''),
};

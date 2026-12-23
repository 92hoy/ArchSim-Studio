import type { NodeType } from '@shared/dsl';
import {
  Cpu,
  Database,
  Globe,
  HardDrive,
  Layers,
  Network,
  Server,
  Users,
  Zap,
} from 'lucide-react';

export function NodeTypeIcon({ type, className = 'h-4 w-4' }: { type: NodeType; className?: string }) {
  switch (type) {
    case 'client':
      return <Users className={className} aria-hidden="true" />;
    case 'cdn':
      return <Globe className={className} aria-hidden="true" />;
    case 'lb':
      return <Network className={className} aria-hidden="true" />;
    case 'api':
      return <Server className={className} aria-hidden="true" />;
    case 'cache':
      return <Zap className={className} aria-hidden="true" />;
    case 'mq':
      return <Layers className={className} aria-hidden="true" />;
    case 'worker':
      return <Cpu className={className} aria-hidden="true" />;
    case 'db':
      return <Database className={className} aria-hidden="true" />;
    case 'storage':
      return <HardDrive className={className} aria-hidden="true" />;
  }
}

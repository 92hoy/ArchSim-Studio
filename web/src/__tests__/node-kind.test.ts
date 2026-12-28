import type { ArchNode } from '@shared/dsl';
import { expect, it } from 'vitest';
import { nodeKindLabel } from '../components/NodeCardView';

const node = (type: 'cdn' | 'db', label: string) => ({ id: 'n', type, label, tier: 'large', replicas: 2 }) as ArchNode;

it('이름이 종류와 같으면 되풀이하지 않고, CDN만 콘텐츠 전송이라고 적는다', () => {
  expect(nodeKindLabel(node('db', '주문 DB'))).toBe('데이터베이스');
  expect(nodeKindLabel(node('db', '데이터베이스'))).toBe('Large 2대');
  expect(nodeKindLabel(node('cdn', 'CDN'))).toBe('콘텐츠 전송');
});

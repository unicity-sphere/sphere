import { useEffect, useRef, useState } from 'react';
import type { NetworkType } from '@unicitylabs/sphere-sdk';
import type { BlockLink } from '../../modules/network-status/blockLink';
import { findCommitment, type CommitmentLocation } from '../../modules/network-status/findCommitment';
import type { GatewayClient } from '../../modules/network-status/gatewayClient';
import { messageOf } from '../../modules/network-status/verify/certificate';
import { InspectorNotice } from './InspectorNotice';

type Finding = { readonly status: 'located'; readonly location: Exclude<CommitmentLocation, { kind: 'found' }> } | { readonly status: 'error'; readonly message: string };

/**
 * Opened by a link that names a commitment without its block: finds the block,
 * then hands the full link to `onFound`, which opens the inspector on it. Until
 * then, and when there is no block to open, it says why.
 */
export function CommitmentFinder(props: { client: GatewayClient; network: NetworkType; stateId: string; onFound(link: BlockLink): void; onClose(): void }) {
  const { client, network, stateId, onFound, onClose } = props;
  const [attempt, setAttempt] = useState(0);
  const key = `${client.baseUrl}|${stateId}|${attempt}`;
  const [finding, setFinding] = useState<{ key: string; finding: Finding } | null>(null);
  const found = useRef(onFound);
  found.current = onFound;

  useEffect(() => {
    const controller = new AbortController();
    let live = true;
    findCommitment(client, network, stateId, controller.signal).then(
      (location) => {
        if (!live) return;
        if (location.kind === 'found') found.current(location.link);
        else setFinding({ key, finding: { status: 'located', location } });
      },
      (error: unknown) => {
        if (live) setFinding({ key, finding: { status: 'error', message: messageOf(error) } });
      },
    );
    return () => {
      live = false;
      controller.abort();
    };
  }, [client, network, stateId, key]);

  const current = finding && finding.key === key ? finding.finding : null;
  if (!current) return <InspectorNotice text="Finding this commitment’s block…" onClose={onClose} />;
  if (current.status === 'error') {
    return <InspectorNotice text={`Couldn’t reach the gateway: ${current.message}`} onClose={onClose} onRetry={() => setAttempt((a) => a + 1)} />;
  }
  const { location } = current;
  const retry = location.kind === 'not-certified' && location.status === 'pending' ? () => setAttempt((a) => a + 1) : undefined;
  return <InspectorNotice text={explain(location, network === 'mainnet' ? 'Mainnet' : 'Testnet')} onClose={onClose} onRetry={retry} />;
}

function explain(location: Exclude<CommitmentLocation, { kind: 'found' }>, label: string): string {
  switch (location.kind) {
    case 'not-certified':
      if (location.status === 'pending') return `This state is accepted on ${label} but not certified yet. Retry in a few seconds.`;
      if (location.status === 'expired') return `This state’s request expired on ${label} before it was certified.`;
      return `No commitment with this state ID is certified on ${label}.`;
    case 'block-unnamed':
      return location.status === 'included'
        ? `This state is certified on ${label}, but the gateway did not say which block lists it.`
        : `The ${label} gateway did not say which block lists this state.`;
    case 'no-shard':
      return `None of ${label}’s shards owns this state ID.`;
  }
}

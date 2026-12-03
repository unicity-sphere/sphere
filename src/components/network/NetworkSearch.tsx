import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { Search, X } from 'lucide-react';
import type { GatewayClient } from '../../modules/network-status/gatewayClient';
import { findBlock, parseSearch, type ShardBlock } from '../../modules/network-status/search';
import { displayShardId } from '../../modules/network-status/roundStore';
import { formatAge, formatInteger } from '../../modules/network-status/format';
import { messageOf } from '../../modules/network-status/errors';

type Answer = { readonly kind: 'shards'; readonly shards: readonly ShardBlock[] } | { readonly kind: 'error'; readonly message: string };

/** One block-number search; `seq` tells a retry, or the same number searched again, from the answer before it. */
interface Request {
  readonly index: number;
  readonly seq: number;
}

/**
 * The network page's search: a lens that opens a field for a block number or a
 * state ID. A state ID names one commitment, so it goes straight to it; a block
 * number names a block on every shard that has reached it, so the shards that
 * have it are listed, and the block opens directly only when one shard has it.
 */
export function NetworkSearch(props: {
  client: GatewayClient;
  /** The newest block number any shard has reached, when known: says whether a missing block is still to come. */
  newestIndex: number | null;
  hrefFor(shardId: string, index: number): string;
  onOpenBlock(shardId: string, index: number): void;
  onFindState(stateId: string): void;
}) {
  const { client, newestIndex, hrefFor, onOpenBlock, onFindState } = props;
  const [expanded, setExpanded] = useState(false);
  const [text, setText] = useState('');
  const [request, setRequest] = useState<Request | null>(null);
  const [answer, setAnswer] = useState<{ seq: number; answer: Answer } | null>(null);
  const seq = useRef(0);
  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const lens = useRef<HTMLButtonElement>(null);
  const focusLens = useRef(false);
  const textRef = useRef(text);
  textRef.current = text;
  const openBlock = useRef(onOpenBlock);
  openBlock.current = onOpenBlock;

  const query = parseSearch(text);

  useEffect(() => {
    if (expanded) field.current?.focus();
    else if (focusLens.current) lens.current?.focus();
    focusLens.current = false;
  }, [expanded]);

  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    let live = true;
    findBlock(client, request.index, controller.signal).then(
      (shards) => {
        if (!live) return;
        setAnswer({ seq: request.seq, answer: { kind: 'shards', shards } });
        const found = shards.filter((s) => s.kind === 'found');
        // An unreadable shard may hold the block too: then the choice is the reader's.
        if (found.length === 1 && shards.every((s) => s.kind !== 'error')) openBlock.current(found[0].shardId, request.index);
      },
      (error: unknown) => {
        if (live) setAnswer({ seq: request.seq, answer: { kind: 'error', message: messageOf(error) } });
      },
    );
    return () => {
      live = false;
      controller.abort();
    };
  }, [client, request]);

  const fold = (restoreFocus: boolean) => {
    focusLens.current = restoreFocus;
    setExpanded(false);
    setText('');
    setRequest(null);
  };

  // A click elsewhere on the page hides the results, and folds a field with nothing in it. A click in a
  // dialog does not: the inspector opened from a result sits outside the page, and closing it should find
  // the list still there.
  useEffect(() => {
    if (!expanded) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (root.current?.contains(target)) return;
      const page = document.getElementById('root');
      if (page && !page.contains(target)) return;
      if (textRef.current.trim() === '') fold(false);
      else setRequest(null);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [expanded]);

  const search = (index: number) => setRequest({ index, seq: ++seq.current });

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (query.kind === 'state') onFindState(query.stateId);
    else if (query.kind === 'block') search(query.index);
  };

  // On the whole search, so Escape also folds it from a result row.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      fold(true);
    }
  };

  if (!expanded) {
    return (
      <button
        ref={lens}
        type="button"
        aria-label="Search blocks and state IDs"
        aria-expanded="false"
        title="Search blocks and state IDs"
        onClick={() => setExpanded(true)}
        className="inline-flex items-center justify-center w-7 h-7 rounded-full border border-neutral-200 dark:border-white/10 bg-white/70 dark:bg-black/40 text-neutral-600 hover:text-neutral-900 dark:text-white/55 dark:hover:text-white transition-colors"
      >
        <Search className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
    );
  }

  const current = request && answer?.seq === request.seq ? answer.answer : null;
  const hint = query.kind === 'invalid' ? `Not a block number or state ID${query.hexDigits !== null && query.hexDigits < 64 ? ` (${query.hexDigits} of 64 hex digits)` : ''}` : null;

  return (
    <div ref={root} onKeyDown={onKeyDown} className="relative order-last basis-full sm:order-none sm:basis-auto">
      <form
        role="search"
        onSubmit={submit}
        className="flex items-center gap-2 rounded-full border border-neutral-300 dark:border-white/15 bg-white/80 dark:bg-black/50 pl-3 pr-1.5 py-1 text-xs w-full sm:w-96 focus-within:border-orange-500 dark:focus-within:border-brand-orange"
      >
        <Search className="w-3.5 h-3.5 shrink-0 text-neutral-400 dark:text-white/40" aria-hidden="true" />
        <input
          ref={field}
          type="search"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setRequest(null);
          }}
          aria-label="Block number or state ID"
          aria-describedby={hint ? 'network-search-hint' : undefined}
          placeholder="Block number or state ID"
          spellCheck={false}
          autoComplete="off"
          className="flex-1 min-w-0 bg-transparent font-mono outline-none placeholder:font-sans placeholder:text-neutral-400 dark:placeholder:text-white/35 [&::-webkit-search-cancel-button]:hidden"
        />
        {(query.kind === 'block' || query.kind === 'state') && (
          <span className="shrink-0 text-[10px] font-mono uppercase tracking-wider text-orange-500 dark:text-brand-orange">{query.kind === 'block' ? 'Block' : 'State ID'}</span>
        )}
        <button
          type="button"
          aria-label="Close search"
          onClick={() => fold(true)}
          className="shrink-0 p-1 rounded-full text-neutral-400 hover:text-neutral-900 dark:text-white/40 dark:hover:text-white transition-colors"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </form>

      {(hint || request) && (
        <div className="absolute right-0 top-full mt-2 z-30 w-full sm:w-96 rounded-2xl border border-neutral-200 dark:border-white/[0.09] bg-white dark:bg-neutral-950 shadow-2xl p-3 text-xs text-neutral-700 dark:text-white/75">
          {hint ? (
            <p id="network-search-hint" className="text-neutral-500 dark:text-white/45">
              {hint}
            </p>
          ) : (
            request && <Results index={request.index} answer={current} newestIndex={newestIndex} hrefFor={hrefFor} onOpenBlock={onOpenBlock} onRetry={() => search(request.index)} />
          )}
        </div>
      )}
    </div>
  );
}

function Results(props: {
  index: number;
  answer: Answer | null;
  newestIndex: number | null;
  hrefFor(shardId: string, index: number): string;
  onOpenBlock(shardId: string, index: number): void;
  onRetry(): void;
}) {
  const { index, answer, newestIndex, hrefFor, onOpenBlock, onRetry } = props;
  const number = formatInteger(index);
  if (!answer) return <p aria-live="polite">Looking up block {number}…</p>;
  if (answer.kind === 'error') {
    return (
      <div className="flex items-center gap-3">
        <p aria-live="polite" className="flex-1">
          Couldn’t reach the gateway: {answer.message}
        </p>
        <button type="button" onClick={onRetry} className="rounded-lg border border-neutral-300 dark:border-white/15 px-3 py-1 font-medium hover:bg-neutral-100 dark:hover:bg-white/10 transition-colors">
          Retry
        </button>
      </div>
    );
  }

  const { shards } = answer;
  const all = shards.map((s) => s.shardId);
  const found = shards.filter((s) => s.kind === 'found').length;
  const failed = shards.filter((s) => s.kind === 'error').length;
  if (found === 0 && failed === 0) {
    const message =
      newestIndex !== null && index > newestIndex
        ? `No shard has reached block ${number} yet. The newest is #${formatInteger(newestIndex)}.`
        : `No shard has block ${number}.`;
    return <p aria-live="polite">{message}</p>;
  }

  let title: string;
  if (found === shards.length) title = shards.length === 1 ? `Block ${number}` : `Block ${number} is on all ${shards.length} shards`;
  else title = `Block ${number} is on ${found} of ${shards.length} shards${failed > 0 ? `; ${failed} couldn’t be read` : ''}`;

  const open = (shardId: string) => (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onOpenBlock(shardId, index);
  };
  const now = Date.now();

  return (
    <>
      <p aria-live="polite" className="mb-2 font-medium text-neutral-900 dark:text-white/90">
        {title}
      </p>
      <ul className="max-h-72 overflow-y-auto -mx-1">
        {shards.map((s) =>
          s.kind === 'missing' ? null : (
            <li key={s.shardId}>
              <a
                href={hrefFor(s.shardId, index)}
                onClick={open(s.shardId)}
                className="flex items-center gap-3 rounded-lg px-1 py-1.5 hover:bg-neutral-100 dark:hover:bg-white/[0.06] hover:text-orange-500 dark:hover:text-brand-orange transition-colors"
              >
                <span className="w-16 shrink-0 font-mono">Shard {displayShardId(s.shardId, all)}</span>
                {s.kind === 'found' ? (
                  <>
                    <span className="flex-1">{s.block.totalCommitments === 0 ? 'empty' : `${formatInteger(s.block.totalCommitments)} ${s.block.totalCommitments === 1 ? 'commitment' : 'commitments'}`}</span>
                    <span className="shrink-0 text-neutral-500 dark:text-white/40">{formatAge(Math.max(0, now - s.block.createdAt))} ago</span>
                  </>
                ) : (
                  <span className="flex-1 min-w-0 truncate text-red-500 dark:text-red-400" title={s.message}>
                    couldn’t load: {s.message}
                  </span>
                )}
              </a>
            </li>
          ),
        )}
      </ul>
    </>
  );
}

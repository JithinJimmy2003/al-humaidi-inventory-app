import { memo, useEffect, useRef, useState } from 'react';
import type { Item } from '../../../shared/types';
import { useApp } from '../context';
import type { Sort } from '../search';
import { Marked, Plate, Stock, Thumb } from './bits';

const FIRST = 60;
const MORE = 150;

interface Props {
  items: Item[];
  words: string[];
  lowAt: number;
  sort: Sort;
  onSort: (s: Sort) => void;
  onOpen: (code: string, warehouse: string) => void;
  /** When several warehouses are shown together, the short tag for each row. */
  tagOf?: (warehouse: string) => string;
  whName: (warehouse: string) => string;
}

export function ItemList({ items, words, lowAt, sort, onSort, onOpen, tagOf, whName }: Props) {
  const { t } = useApp();
  const [visible, setVisible] = useState(FIRST);
  const sentinel = useRef<HTMLLIElement>(null);

  // Draw rows in batches as the list scrolls, so 1,700 rows stay quick on phones.
  useEffect(() => setVisible(FIRST), [items]);
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((e) => e[0].isIntersecting && setVisible((v) => v + MORE), { rootMargin: '800px' });
    io.observe(el);
    return () => io.disconnect();
  }, [visible, items]);

  const header = (key: Sort, label: string, className: string) => {
    const active = sort === key || (key === 'stockHigh' && sort === 'stockLow');
    const next: Sort = key === 'stockHigh' && sort === 'stockHigh' ? 'stockLow' : key;
    return (
      <span className={className}>
        <button type="button" className={`col-btn${active ? ' is-active' : ''}`} aria-pressed={active} aria-label={`${t.sortBy}: ${label}`} onClick={() => onSort(active && key !== 'stockHigh' ? 'relevance' : next)}>
          {label}
          <span className="col-arrow" aria-hidden="true">
            {active ? (sort === 'stockHigh' ? '↓' : '↑') : ''}
          </span>
        </button>
      </span>
    );
  };

  return (
    <div className="list">
      <div className="list-head" role="group" aria-label={t.sortBy}>
        <span className="c-thumb" aria-hidden="true" />
        {header('code', t.colCode, 'c-code')}
        {header('name', t.colName, 'c-name')}
        {header('bin', t.colBin, 'c-bin')}
        {header('stockHigh', t.colStock, 'c-stock')}
      </div>
      <ul className="rows">
        {items.slice(0, visible).map((item) => (
          <Row key={`${item.warehouse}:${item.code}`} item={item} words={words} lowAt={lowAt} onOpen={onOpen} tag={tagOf?.(item.warehouse)} whLabel={whName(item.warehouse)} />
        ))}
        {visible < items.length && <li ref={sentinel} className="rows-more" aria-hidden="true" />}
      </ul>
    </div>
  );
}

interface RowProps {
  item: Item;
  words: string[];
  lowAt: number;
  onOpen: (code: string, warehouse: string) => void;
  tag?: string;
  whLabel: string;
}

const Row = memo(function Row({ item, words, lowAt, onOpen, tag, whLabel }: RowProps) {
  return (
    <li>
      <a
        className="row"
        href={`?item=${encodeURIComponent(item.code)}`}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
          e.preventDefault();
          onOpen(item.code, item.warehouse);
        }}
      >
        <span className="c-thumb">
          <Thumb src={item.cover} />
        </span>
        <span className="c-code code" dir="ltr">
          <Marked text={item.code} words={words} />
        </span>
        <span className="c-name">
          <bdi>
            <Marked text={item.name} words={words} />
          </bdi>
          {item.ref && (
            <bdi className="ref">
              <Marked text={item.ref} words={words} />
            </bdi>
          )}
        </span>
        <span className="c-bin">
          {tag && (
            <span className="wh-tag" title={whLabel}>
              <span className="visually-hidden">{whLabel}: </span>
              <span aria-hidden="true">{tag}</span>
            </span>
          )}
          <Plate location={item.location} words={words} />
        </span>
        <span className="c-stock">
          <Stock stock={item.stock} lowAt={lowAt} />
        </span>
      </a>
    </li>
  );
});

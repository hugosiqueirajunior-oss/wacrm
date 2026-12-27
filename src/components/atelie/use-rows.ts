'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import type { Row } from '@/lib/atelie/core';

export function useRows(table: string, order: string, ascending = false) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const request = ++latest.current;
    const { data, error } = await createClient()
      .from(table)
      .select('*')
      .order(order, { ascending, nullsFirst: false })
      .limit(1000);
    if (request !== latest.current) return;
    if (error) {
      console.error(`[atelie] ${table}:`, error);
      setFailed(true);
      return;
    }
    setFailed(false);
    setRows((data ?? []) as Row[]);
  }, [table, order, ascending]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- estado só muda depois da resposta
    void reload();
  }, [reload]);

  return { rows, failed, reload };
}

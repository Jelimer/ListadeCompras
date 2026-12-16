import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  CloudSyncConfig,
  CloudSyncSnapshot,
  CloudSyncStatus,
  PurchaseReceipt,
  RouteOrigin,
  ShoppingItem,
  TripsData,
} from '../types';
import { loadStoredCoordinates } from '../utils/storage';
import {
  executeCloudConnect,
  executeCloudPullOrReconcile,
  executeCloudPush,
  loadDeletedTombstones,
  loadStoredCloudSyncConfig,
  pruneDeletedTombstones,
  saveDeletedTombstones,
  saveStoredCloudSyncConfig,
} from '../utils/cloudSync';
import { CloudSyncModal } from './CloudSyncModal';

export interface CloudSyncControllerProps {
  isOpen: boolean;
  onClose: () => void;
  isOnline: boolean;
  items: ShoppingItem[];
  budget: number;
  receipts: PurchaseReceipt[];
  locationOrder: string[];
  tripsData: TripsData;
  origin: RouteOrigin;
  coordsRevision: number;
  isApplyingRemoteRef: React.MutableRefObject<boolean>;
  onApplySnapshot: (snapshot: CloudSyncSnapshot) => void;
  onSyncMetaChange: (status: CloudSyncStatus, enabled: boolean) => void;
}

export const CloudSyncController: React.FC<CloudSyncControllerProps> = ({
  isOpen,
  onClose,
  isOnline,
  items,
  budget,
  receipts,
  locationOrder,
  tripsData,
  origin,
  coordsRevision,
  isApplyingRemoteRef,
  onApplySnapshot,
  onSyncMetaChange,
}) => {
  const [config, setConfig] = useState<CloudSyncConfig>(() => loadStoredCloudSyncConfig());
  const configRef = useRef<CloudSyncConfig>(config);
  configRef.current = config;

  const [status, setStatusState] = useState<CloudSyncStatus>(() => {
    const cfg = loadStoredCloudSyncConfig();
    if (!cfg.enabled || !cfg.syncKey) return 'disabled';
    return isOnline ? 'idle' : 'offline';
  });
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const itemsRef = useRef(items);
  const prevItemIdsRef = useRef<Set<string>>(new Set(items.map((it) => it.id)));
  itemsRef.current = items;

  const budgetRef = useRef(budget);
  budgetRef.current = budget;
  const receiptsRef = useRef(receipts);
  receiptsRef.current = receipts;
  const locationOrderRef = useRef(locationOrder);
  locationOrderRef.current = locationOrder;
  const tripsDataRef = useRef(tripsData);
  tripsDataRef.current = tripsData;
  const originRef = useRef(origin);
  originRef.current = origin;

  const tombstonesRef = useRef<Record<string, number>>(loadDeletedTombstones());
  const syncInFlightRef = useRef(false);
  const pushDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isFirstAutoPushRef = useRef(true);

  const setStatus = useCallback(
    (next: CloudSyncStatus) => {
      setStatusState(next);
      onSyncMetaChange(next, configRef.current.enabled);
    },
    [onSyncMetaChange]
  );

  const updateConfig = useCallback(
    (updater: (prev: CloudSyncConfig) => CloudSyncConfig): CloudSyncConfig => {
      const next = updater(configRef.current);
      configRef.current = next;
      setConfig(next);
      saveStoredCloudSyncConfig(next);
      onSyncMetaChange(
        next.enabled ? (navigator.onLine ? status : 'offline') : 'disabled',
        next.enabled
      );
      return next;
    },
    [onSyncMetaChange, status]
  );

  // Detectar borrados/restauraciones locales de ítems para mantener tombstones actualizados
  useEffect(() => {
    const nextIds = new Set(items.map((it) => it.id));
    if (!isApplyingRemoteRef.current) {
      const prevIds = prevItemIdsRef.current;
      const now = Date.now();
      let changed = false;
      const nextTombstones = { ...tombstonesRef.current };

      for (const oldId of prevIds) {
        if (!nextIds.has(oldId)) {
          nextTombstones[oldId] = now;
          changed = true;
        }
      }
      for (const id of nextIds) {
        if (nextTombstones[id] !== undefined) {
          delete nextTombstones[id];
          changed = true;
        }
      }
      if (changed) {
        const pruned = pruneDeletedTombstones(nextTombstones, now);
        tombstonesRef.current = pruned;
        saveDeletedTombstones(pruned);
      }
    }
    prevItemIdsRef.current = nextIds;
  }, [items, isApplyingRemoteRef]);

  const buildLocalSnapshot = useCallback((): CloudSyncSnapshot => {
    return {
      version: 1,
      revision: configRef.current.lastSyncedRevision,
      updatedAt: Date.now(),
      items: itemsRef.current,
      budget: budgetRef.current,
      receipts: receiptsRef.current,
      storeCoordinates: loadStoredCoordinates(),
      locationOrder: locationOrderRef.current,
      tripsData: tripsDataRef.current,
      origin: originRef.current,
      tombstones: tombstonesRef.current,
    };
  }, []);

  const applySnapshotWithTombstones = useCallback(
    (snapshot: CloudSyncSnapshot) => {
      const pruned = pruneDeletedTombstones(snapshot.tombstones || {});
      tombstonesRef.current = pruned;
      saveDeletedTombstones(pruned);
      prevItemIdsRef.current = new Set((snapshot.items || []).map((i) => i.id));
      onApplySnapshot(snapshot);
    },
    [onApplySnapshot]
  );

  const getCallbacks = useCallback(
    () => ({
      getConfig: () => configRef.current,
      updateConfig,
      buildLocalSnapshot,
      applySnapshot: applySnapshotWithTombstones,
      setStatus,
      setError: setErrorMessage,
    }),
    [applySnapshotWithTombstones, buildLocalSnapshot, setStatus, updateConfig]
  );

  const runPush = useCallback(
    async (options?: { force?: boolean }) => {
      if (syncInFlightRef.current) {
        return { ok: true, message: 'Sincronización en curso...' };
      }
      syncInFlightRef.current = true;
      try {
        return await executeCloudPush(getCallbacks(), options);
      } finally {
        syncInFlightRef.current = false;
      }
    },
    [getCallbacks]
  );

  const runPull = useCallback(
    async (options?: { forcePull?: boolean; silent?: boolean }) => {
      if (syncInFlightRef.current) {
        return { ok: true, message: 'Sincronización en curso...' };
      }
      syncInFlightRef.current = true;
      try {
        return await executeCloudPullOrReconcile(getCallbacks(), options);
      } finally {
        syncInFlightRef.current = false;
      }
    },
    [getCallbacks]
  );

  const handleConnect = useCallback(
    async (rawKey: string) => {
      if (syncInFlightRef.current) {
        return { ok: true, message: 'Sincronización en curso...' };
      }
      syncInFlightRef.current = true;
      try {
        return await executeCloudConnect(rawKey, getCallbacks());
      } finally {
        syncInFlightRef.current = false;
      }
    },
    [getCallbacks]
  );

  const handleSyncNow = useCallback(() => runPull(), [runPull]);
  const handleForcePush = useCallback(() => runPush({ force: true }), [runPush]);
  const handleForcePull = useCallback(() => runPull({ forcePull: true }), [runPull]);

  const handleDisconnect = useCallback(() => {
    if (pushDebounceRef.current) {
      clearTimeout(pushDebounceRef.current);
      pushDebounceRef.current = null;
    }
    updateConfig(() => ({
      enabled: false,
      syncKey: '',
      lastSyncedRevision: 0,
      lastSyncedAt: null,
      pendingPush: false,
    }));
    setStatus('disabled');
    setErrorMessage(null);
  }, [setStatus, updateConfig]);

  // Auto-pull al montar, al volver a enfocar la pestaña, al recuperar señal y cada 30s
  useEffect(() => {
    if (!config.enabled || !config.syncKey) return;

    if (isOnline) {
      void runPull({ silent: true });
    } else {
      setStatus('offline');
    }

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void runPull({ silent: true });
      }
    };

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void runPull({ silent: true });
      }
    }, 30000);

    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [config.enabled, config.syncKey, isOnline, runPull, setStatus]);

  // Auto-subida con debounce (1.2s) cuando cambia cualquier dato local
  useEffect(() => {
    if (isFirstAutoPushRef.current) {
      isFirstAutoPushRef.current = false;
      return;
    }
    if (!configRef.current.enabled || !configRef.current.syncKey) return;
    if (isApplyingRemoteRef.current) return;

    updateConfig((prev) => (prev.pendingPush ? prev : { ...prev, pendingPush: true }));

    if (!isOnline) {
      setStatus('offline');
      return;
    }

    if (pushDebounceRef.current) {
      clearTimeout(pushDebounceRef.current);
    }
    pushDebounceRef.current = setTimeout(() => {
      pushDebounceRef.current = null;
      void runPush();
    }, 1200);

    return () => {
      if (pushDebounceRef.current) {
        clearTimeout(pushDebounceRef.current);
        pushDebounceRef.current = null;
      }
    };
  }, [
    items,
    budget,
    receipts,
    locationOrder,
    tripsData,
    origin,
    coordsRevision,
    isOnline,
    isApplyingRemoteRef,
    runPush,
    setStatus,
    updateConfig,
  ]);

  if (!isOpen) return null;

  return (
    <CloudSyncModal
      isOpen={isOpen}
      onClose={onClose}
      config={config}
      status={status}
      errorMessage={errorMessage}
      localItemsCount={items.length}
      onConnect={handleConnect}
      onSyncNow={handleSyncNow}
      onForcePush={handleForcePush}
      onForcePull={handleForcePull}
      onDisconnect={handleDisconnect}
    />
  );
};

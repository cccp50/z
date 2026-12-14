'use client';
// Синхронизация вкладок демо-версии — по образцу LocalIndexedDb +
// BroadcastChannel в tldraw: записавшая вкладка вещает состояние досок,
// остальные принимают и мержат. Дифф на уровне доски: чужие доски
// заменяются только если их updatedAt свежее (LWW, без удаления —
// удаление доски в другой вкладке подтянется при следующей полной
// перезагрузке страницы из localStorage).
import type { Board } from './types';
const CHANNEL = 'klaster-tab-sync';
type TabMessage = {
    type: 'boards';
    from: string;
    boards: Record<string, Board>;
};
const tabId = Math.random().toString(36).slice(2, 10);
let channel: BroadcastChannel | null = null;
let onRemote: ((boards: Record<string, Board>) => void) | null = null;
export function tabSyncAvailable(): boolean {
    return typeof BroadcastChannel !== 'undefined' &&
        typeof localStorage !== 'undefined' &&
        !hostAvailable();
}
function hostAvailable(): boolean {
    return typeof window !== 'undefined' &&
        !!(window as unknown as {
            chrome?: {
                webview?: unknown;
            };
        }).chrome?.webview;
}
export function initTabSync(cb: (boards: Record<string, Board>) => void): void {
    if (!tabSyncAvailable() || channel)
        return;
    onRemote = cb;
    try {
        channel = new BroadcastChannel(CHANNEL);
        channel.onmessage = (e: MessageEvent) => {
            const msg = e.data as TabMessage | null;
            if (!msg || msg.type !== 'boards' || msg.from === tabId)
                return;
            if (msg.boards && typeof msg.boards === 'object')
                onRemote?.(msg.boards);
        };
    }
    catch {
        channel = null;
    }
}
export function broadcastBoards(boards: Record<string, Board>): void {
    try {
        channel?.postMessage({
            type: 'boards',
            from: tabId,
            boards,
        } satisfies TabMessage);
    }
    catch {
        // Канал мог закрыться вместе с выгрузкой страницы — не критично.
    }
}

import { useEffect, useState } from "react";
import {
  ArrowRightLeft,
  CheckCircle2,
  FolderOpen,
  KeyRound,
  Laptop,
  Loader2,
  Lock,
  Plus,
  Radio,
  RefreshCw,
  Trash2,
  UserCheck,
  Wifi,
  WifiOff,
  X,
  Zap,
} from "lucide-react";
import { getSetting, saveSetting } from "../services/database";
import {
  fetchPeerRemoteTree,
  pickSingleFolder,
  pullFromPeer,
  transferToPeer,
} from "../services/tauri";
import { useJarvisStore } from "../store/useJarvisStore";
import type {
  ItemRecord,
  PeerRecord,
  RemoteCachedItem,
  RemoteTreeNode,
} from "../types";

export function PeerNetworkModal({ onClose }: { onClose: () => void }) {
  const {
    deviceInfo,
    peers,
    discoveredPeers,
    networkSettings,
    connectPeer,
    syncActivePeer,
    removePeerById,
    savePeerMac,
    wakeActivePeer,
    runPeerSessionAction,
    saveNetworkSettings,
    refreshDiscoveredPeers,
  } = useJarvisStore();

  const [ip, setIp] = useState("");
  const [port, setPort] = useState("47821");
  const [macAddress, setMacAddress] = useState("");
  const [macDrafts, setMacDrafts] = useState<Record<number, string>>({});
  const [peerSecret, setPeerSecret] = useState(
    networkSettings?.pairingSecret ?? ""
  );
  const [localSecret, setLocalSecret] = useState(
    networkSettings?.pairingSecret ?? ""
  );
  const [localTransferDir, setLocalTransferDir] = useState(
    networkSettings?.defaultTransferDir ?? ""
  );
  const [localRoots, setLocalRoots] = useState<string[]>(
    networkSettings?.allowedRemoteRoots ?? []
  );
  const [connecting, setConnecting] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  useEffect(() => {
    void refreshDiscoveredPeers();
  }, [refreshDiscoveredPeers]);

  useEffect(() => {
    if (networkSettings) {
      setLocalSecret(networkSettings.pairingSecret);
      setLocalTransferDir(networkSettings.defaultTransferDir);
      setLocalRoots(networkSettings.allowedRemoteRoots ?? []);
      if (!peerSecret) {
        setPeerSecret(networkSettings.pairingSecret);
      }
    }
  }, [networkSettings]);

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ip.trim() || connecting) return;
    setConnecting(true);
    try {
      const parsedPort = Number.parseInt(port, 10) || 47821;
      const peer = await connectPeer(
        ip.trim(),
        parsedPort,
        peerSecret,
        macAddress.trim() || undefined
      );
      if (peer) {
        setIp("");
        setMacAddress("");
      }
    } finally {
      setConnecting(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingSettings) return;
    setSavingSettings(true);
    try {
      await saveNetworkSettings(localSecret, localTransferDir, localRoots);
    } finally {
      setSavingSettings(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-xl bg-[#12151C] border border-[#1F2430] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#1F2430]">
          <div className="flex items-center gap-2.5">
            <Radio className="w-4 h-4 text-sky-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              P2P Сеть устройств JarvisHub
            </h3>
          </div>
          <button
            onClick={onClose}
            className="text-slate-500 hover:text-slate-200 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Local node info & settings */}
          <form
            onSubmit={handleSaveSettings}
            className="rounded-xl bg-[#0B0D10] border border-[#1F2430] p-4 space-y-3"
          >
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                <KeyRound className="w-3.5 h-3.5 text-sky-400" />
                Настройки этого устройства
              </div>
              <span className="text-[11px] font-mono text-sky-400 bg-sky-500/10 border border-sky-500/20 px-2 py-0.5 rounded">
                {deviceInfo?.localIp ?? "127.0.0.1"}:
                {networkSettings?.serverPort ?? 47821}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Pairing-ключ (общий токен пары)
                </label>
                <input
                  type="text"
                  value={localSecret}
                  onChange={(e) => setLocalSecret(e.target.value)}
                  placeholder="Автоматический ключ"
                  className="w-full rounded-lg bg-[#12151C] border border-[#1F2430] px-3 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-sky-500/60"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Папка приёма файлов по умолчанию
                </label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={localTransferDir}
                    onChange={(e) => setLocalTransferDir(e.target.value)}
                    className="flex-1 min-w-0 rounded-lg bg-[#12151C] border border-[#1F2430] px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-sky-500/60"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const picked = await pickSingleFolder(
                        "Выберите папку приёма по умолчанию"
                      );
                      if (picked) setLocalTransferDir(picked);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-[#171B24] hover:bg-[#1F2430] border border-[#1F2430] text-slate-300"
                    title="Выбрать папку"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-[#1F2430]/70">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-slate-300">
                  Разрешённые корневые папки (Диски для второго ПК)
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    const picked = await pickSingleFolder(
                      "Добавить корневую папку / диск в белый список"
                    );
                    if (picked && !localRoots.includes(picked)) {
                      setLocalRoots((prev) => [...prev, picked]);
                    }
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] bg-[#171B24] hover:bg-[#1F2430] border border-[#1F2430] hover:border-sky-500/40 text-sky-300 transition-colors"
                >
                  <Plus className="w-3 h-3" />
                  Добавить папку
                </button>
              </div>

              {localRoots.length === 0 ? (
                <p className="text-[11px] text-slate-500">
                  Список пуст — удалённый доступ к дискам этого устройства отключён.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-28 overflow-y-auto">
                  {localRoots.map((rootPath) => (
                    <div
                      key={rootPath}
                      className="flex items-center justify-between gap-2 rounded-lg bg-[#12151C] border border-[#1F2430] px-2.5 py-1.5"
                    >
                      <span className="text-[11px] font-mono text-slate-300 truncate">
                        {rootPath}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setLocalRoots((prev) =>
                            prev.filter((p) => p !== rootPath)
                          )
                        }
                        title="Убрать из разрешённых"
                        className="text-slate-500 hover:text-rose-400 transition-colors shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingSettings}
                className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-[#171B24] hover:bg-[#1F2430] border border-[#1F2430] hover:border-sky-500/40 text-sky-300 transition-colors"
              >
                {savingSettings ? "Сохранение..." : "Сохранить настройки"}
              </button>
            </div>
          </form>

          {/* Auto-discovered LAN peers */}
          {discoveredPeers.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-300">
                  Обнаруженные в локальной сети (UDP Beacon)
                </span>
                <button
                  type="button"
                  onClick={() => void refreshDiscoveredPeers()}
                  className="text-[11px] text-sky-400 hover:text-sky-300"
                >
                  Обновить
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {discoveredPeers.map((dp) => (
                  <button
                    key={`${dp.ip}:${dp.port}`}
                    type="button"
                    onClick={() => {
                      setIp(dp.ip);
                      setPort(String(dp.port));
                    }}
                    className="flex items-center justify-between rounded-lg bg-[#0B0D10] hover:bg-[#171B24] border border-[#1F2430] hover:border-sky-500/40 px-3 py-2 text-left transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-200 truncate">
                        {dp.hostname}
                      </p>
                      <p className="text-[10px] font-mono text-slate-500">
                        {dp.ip}:{dp.port} • {dp.os}
                      </p>
                    </div>
                    <span className="text-[11px] text-sky-400 shrink-0 ml-2">
                      Выбрать
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Manual Connect Form */}
          <form
            onSubmit={handleConnect}
            className="rounded-xl bg-[#0B0D10] border border-[#1F2430] p-4 space-y-3"
          >
            <div className="text-xs font-semibold text-slate-200">
              Подключить устройство по IP-адресу
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <div className="sm:col-span-4">
                <label className="block text-[11px] text-slate-400 mb-1">
                  Локальный IP пира
                </label>
                <input
                  type="text"
                  value={ip}
                  onChange={(e) => setIp(e.target.value)}
                  placeholder="192.168.1.42"
                  className="w-full rounded-lg bg-[#12151C] border border-[#1F2430] px-3 py-1.5 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-sky-500/60"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] text-slate-400 mb-1">
                  Порт
                </label>
                <input
                  type="text"
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                  className="w-full rounded-lg bg-[#12151C] border border-[#1F2430] px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-sky-500/60"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[11px] text-slate-400 mb-1">
                  Pairing-ключ
                </label>
                <input
                  type="text"
                  value={peerSecret}
                  onChange={(e) => setPeerSecret(e.target.value)}
                  className="w-full rounded-lg bg-[#12151C] border border-[#1F2430] px-3 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-sky-500/60"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[11px] text-slate-400 mb-1">
                  MAC-адрес (WoL)
                </label>
                <input
                  type="text"
                  value={macAddress}
                  onChange={(e) => setMacAddress(e.target.value)}
                  placeholder="AA:BB:CC:DD:EE:FF"
                  className="w-full rounded-lg bg-[#12151C] border border-[#1F2430] px-2.5 py-1.5 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-sky-500/60"
                />
              </div>
            </div>
            <div className="space-y-2 pt-2 border-t border-[#1F2430]/70">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-slate-300">
                  Разрешённые корневые папки (Диски для второго ПК)
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    const picked = await pickSingleFolder(
                      "Добавить корневую папку / диск в белый список"
                    );
                    if (picked && !localRoots.includes(picked)) {
                      setLocalRoots((prev) => [...prev, picked]);
                    }
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] bg-[#171B24] hover:bg-[#1F2430] border border-[#1F2430] hover:border-sky-500/40 text-sky-300 transition-colors"
                >
                  <Plus className="w-3 h-3" />
                  Добавить папку
                </button>
              </div>

              {localRoots.length === 0 ? (
                <p className="text-[11px] text-slate-500">
                  Список пуст — удалённый доступ к дискам этого устройства отключён.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-28 overflow-y-auto">
                  {localRoots.map((rootPath) => (
                    <div
                      key={rootPath}
                      className="flex items-center justify-between gap-2 rounded-lg bg-[#12151C] border border-[#1F2430] px-2.5 py-1.5"
                    >
                      <span className="text-[11px] font-mono text-slate-300 truncate">
                        {rootPath}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setLocalRoots((prev) =>
                            prev.filter((p) => p !== rootPath)
                          )
                        }
                        title="Убрать из разрешённых"
                        className="text-slate-500 hover:text-rose-400 transition-colors shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={!ip.trim() || connecting}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-medium text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:opacity-40 transition-colors"
              >
                {connecting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                Подключить и синхронизировать
              </button>
            </div>
          </form>

          {/* Registered Peers List */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-300">
              Сохранённые устройства ({peers.length})
            </div>
            {peers.length === 0 ? (
              <p className="text-xs text-slate-500 py-3">
                Пока не добавлено ни одного устройства.
              </p>
            ) : (
              <div className="space-y-2">
                {peers.map((peer) => {
                  const isOnline = peer.status === "online";
                  const macDraft =
                    macDrafts[peer.id] ?? peer.mac_address ?? "";
                  return (
                    <div
                      key={peer.id}
                      className="rounded-lg bg-[#0B0D10] border border-[#1F2430] px-3.5 py-2.5 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Laptop className="w-4 h-4 text-slate-400 shrink-0" />
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-semibold text-slate-100 truncate">
                                {peer.device_name}
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded ${
                                  isOnline
                                    ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                                    : "bg-slate-800 text-slate-400 border border-slate-700"
                                }`}
                              >
                                {isOnline ? (
                                  <Wifi className="w-2.5 h-2.5" />
                                ) : (
                                  <WifiOff className="w-2.5 h-2.5" />
                                )}
                                {isOnline ? "Online" : "Offline (кэш)"}
                              </span>
                            </div>
                            <p className="text-[10px] font-mono text-slate-500 mt-0.5">
                              {peer.last_ip}:{peer.port} • {peer.os}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => void wakeActivePeer(peer.id)}
                            title="Включить ПК (Wake-on-LAN)"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-[10px] font-medium text-emerald-300 transition-colors"
                          >
                            <Zap className="w-3 h-3" />
                            WoL
                          </button>
                          <button
                            type="button"
                            onClick={() => void syncActivePeer(peer.id)}
                            title="Синхронизировать сейчас"
                            className="p-1.5 rounded-md bg-[#12151C] hover:bg-[#171B24] border border-[#1F2430] text-slate-300 hover:text-sky-400 transition-colors"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void removePeerById(peer.id)}
                            title="Удалить пир"
                            className="p-1.5 rounded-md bg-[#12151C] hover:bg-rose-500/15 border border-[#1F2430] text-slate-400 hover:text-rose-400 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap pt-1 border-t border-[#1F2430]/70">
                        <input
                          type="text"
                          value={macDraft}
                          onChange={(e) =>
                            setMacDrafts((prev) => ({
                              ...prev,
                              [peer.id]: e.target.value,
                            }))
                          }
                          placeholder="MAC-адрес (AA:BB:CC:DD:EE:FF)"
                          className="flex-1 min-w-[170px] rounded bg-[#12151C] border border-[#1F2430] px-2 py-1 text-[11px] font-mono text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-sky-500/60"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            void savePeerMac(peer.id, macDraft)
                          }
                          className="px-2.5 py-1 rounded bg-[#171B24] hover:bg-[#1F2430] border border-[#1F2430] text-[10px] text-sky-300"
                        >
                          Сохранить MAC
                        </button>
                        {isOnline && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                void runPeerSessionAction(
                                  peer.id,
                                  "unlock_kids",
                                  60
                                )
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-[10px] text-sky-300"
                            >
                              <UserCheck className="w-3 h-3" />
                              Kids 60м
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void runPeerSessionAction(peer.id, "lock")
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-[10px] text-rose-300"
                            >
                              <Lock className="w-3 h-3" />
                              Блок
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

interface TransferModalProps {
  mode: "upload" | "download";
  peer: PeerRecord;
  localItem?: ItemRecord;
  remoteItem?: RemoteCachedItem;
  onClose: () => void;
}

export function TransferModal({
  mode,
  peer,
  localItem,
  remoteItem,
  onClose,
}: TransferModalProps) {
  const {
    nodes,
    networkSettings,
    activeTransfer,
    setActiveTransfer,
    refreshLocalItems,
    refreshPeersAndCache,
    pushToast,
  } = useJarvisStore();

  const itemName =
    mode === "upload" ? localItem?.name ?? "" : remoteItem?.name ?? "";

  const defaultRemoteDir =
    peer.os.toLowerCase().includes("win")
      ? "C:\\Users\\Public\\JarvisTransfer"
      : "~/Desktop/JarvisTransfer";

  const [targetDir, setTargetDir] = useState(
    mode === "download"
      ? networkSettings?.defaultTransferDir ?? ""
      : defaultRemoteDir
  );
  const [targetNodeId, setTargetNodeId] = useState<string>("");
  const [remoteNodes, setRemoteNodes] = useState<RemoteTreeNode[]>([]);
  const [loadingRemoteNodes, setLoadingRemoteNodes] = useState(false);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    setActiveTransfer(null);
    const prefKey =
      mode === "upload"
        ? `peer_target_dir_${peer.id}`
        : "local_download_target_dir";

    void getSetting(prefKey).then((saved) => {
      if (saved && saved.trim()) {
        setTargetDir(saved);
      } else if (mode === "download" && networkSettings?.defaultTransferDir) {
        setTargetDir(networkSettings.defaultTransferDir);
      }
    });

    if (mode === "upload") {
      setLoadingRemoteNodes(true);
      void fetchPeerRemoteTree(peer.id)
        .then((tree) => {
          setRemoteNodes(tree.nodes);
          const firstSub = tree.nodes.find((n) => n.parentId !== null);
          if (firstSub) {
            setTargetNodeId(String(firstSub.id));
          } else if (tree.nodes[0]) {
            setTargetNodeId(String(tree.nodes[0].id));
          }
        })
        .catch(() => {
          setRemoteNodes([]);
        })
        .finally(() => setLoadingRemoteNodes(false));
    } else {
      const firstSub = nodes.find((n) => n.parent_id !== null);
      if (firstSub) setTargetNodeId(String(firstSub.id));
      else if (nodes[0]) setTargetNodeId(String(nodes[0].id));
    }
  }, [mode, peer.id, networkSettings, nodes, setActiveTransfer]);

  const handleStart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (running || !targetDir.trim()) return;

    setRunning(true);
    const parsedNodeId = targetNodeId ? Number.parseInt(targetNodeId, 10) : null;
    const prefKey =
      mode === "upload"
        ? `peer_target_dir_${peer.id}`
        : "local_download_target_dir";
    await saveSetting(prefKey, targetDir.trim());

    try {
      if (mode === "upload" && localItem) {
        const res = await transferToPeer(
          peer.id,
          localItem.physical_path,
          targetDir.trim(),
          parsedNodeId
        );
        await refreshPeersAndCache();
        pushToast({
          type: "success",
          title: `Передано на ${peer.device_name}`,
          description: `${localItem.name} • Файлов: ${res.filesTransferred} • ${res.targetDir}`,
        });
        onClose();
      } else if (mode === "download" && remoteItem) {
        const res = await pullFromPeer(
          peer.id,
          remoteItem.physical_path,
          remoteItem.item_type,
          targetDir.trim(),
          parsedNodeId
        );
        await refreshLocalItems();
        pushToast({
          type: "success",
          title: `Скачано с ${peer.device_name}`,
          description: `${remoteItem.name} • Файлов: ${res.filesTransferred} • ${res.targetDir}`,
        });
        onClose();
      }
    } catch (err) {
      pushToast({
        type: "error",
        title:
          mode === "upload"
            ? "Ошибка передачи на второй ПК"
            : "Ошибка скачивания со второго ПК",
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setRunning(false);
    }
  };

  const nodeOptions =
    mode === "upload"
      ? remoteNodes.map((n) => ({
          id: n.id,
          label:
            n.parentId !== null
              ? `${
                  remoteNodes.find((p) => p.id === n.parentId)?.title ?? ""
                } / ${n.title}`
              : n.title,
        }))
      : nodes.map((n) => ({
          id: n.id,
          label:
            n.parent_id !== null
              ? `${nodes.find((p) => p.id === n.parent_id)?.title ?? ""} / ${
                  n.title
                }`
              : n.title,
        }));

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg rounded-xl bg-[#12151C] border border-[#1F2430] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#1F2430]">
          <div className="flex items-center gap-2.5 min-w-0">
            <ArrowRightLeft className="w-4 h-4 text-sky-400 shrink-0" />
            <h3 className="text-sm font-semibold text-slate-100 truncate">
              {mode === "upload"
                ? `Перенести на ${peer.device_name}`
                : `Скачать с ${peer.device_name}`}
            </h3>
          </div>
          <button
            onClick={onClose}
            disabled={running}
            className="text-slate-500 hover:text-slate-200 disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleStart} className="p-5 space-y-4">
          <div className="rounded-lg bg-[#0B0D10] border border-[#1F2430] px-3 py-2.5">
            <p className="text-xs font-medium text-slate-200 truncate">
              {itemName}
            </p>
            <p className="text-[11px] font-mono text-slate-500 truncate mt-0.5">
              {mode === "upload"
                ? localItem?.physical_path
                : remoteItem?.physical_path}
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1.5">
              {mode === "upload"
                ? `Целевая папка на ${peer.device_name}`
                : "Целевая папка на этом ПК"}
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={targetDir}
                onChange={(e) => setTargetDir(e.target.value)}
                disabled={running}
                className="flex-1 rounded-lg bg-[#0B0D10] border border-[#1F2430] px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-sky-500/60"
              />
              {mode === "download" && (
                <button
                  type="button"
                  disabled={running}
                  onClick={async () => {
                    const picked = await pickSingleFolder(
                      "Выберите папку для сохранения"
                    );
                    if (picked) setTargetDir(picked);
                  }}
                  className="px-3 py-2 rounded-lg bg-[#171B24] hover:bg-[#1F2430] border border-[#1F2430] text-slate-300"
                >
                  <FolderOpen className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1.5">
              Автопривязка в раздел JarvisHub
              {loadingRemoteNodes && " (загрузка разделов...)"}
            </label>
            <select
              value={targetNodeId}
              onChange={(e) => setTargetNodeId(e.target.value)}
              disabled={running}
              className="w-full rounded-lg bg-[#0B0D10] border border-[#1F2430] px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-sky-500/60"
            >
              <option value="">Не привязывать в раздел (только сохранить файл)</option>
              {nodeOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* Live Transfer Progress */}
          {activeTransfer && (
            <div className="rounded-lg bg-[#0B0D10] border border-[#1F2430] p-3 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-200 font-medium truncate pr-2">
                  {activeTransfer.status === "completed" ? (
                    <span className="inline-flex items-center gap-1 text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Завершено
                    </span>
                  ) : (
                    activeTransfer.currentFile
                  )}
                </span>
                <span className="font-mono text-sky-400 shrink-0">
                  {activeTransfer.percent.toFixed(0)}% •{" "}
                  {activeTransfer.speedMbps.toFixed(1)} МБ/с
                </span>
              </div>

              <div className="w-full h-2 rounded-full bg-[#171B24] overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-sky-500 to-cyan-400 transition-all duration-150"
                  style={{ width: `${activeTransfer.percent}%` }}
                />
              </div>

              <div className="flex items-center justify-between text-[10px] font-mono text-slate-500">
                <span>
                  Файлы: {activeTransfer.filesDone} / {activeTransfer.filesTotal}
                </span>
                <span>
                  {(activeTransfer.bytesTransferred / (1024 * 1024)).toFixed(2)}{" "}
                  / {(activeTransfer.totalBytes / (1024 * 1024)).toFixed(2)} МБ
                </span>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={running}
              className="px-3.5 py-1.5 rounded-lg text-xs font-medium text-slate-300 bg-[#171B24] hover:bg-[#1F2430] border border-[#1F2430] disabled:opacity-40"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={running || !targetDir.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-medium text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:opacity-40 transition-colors"
            >
              {running && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {mode === "upload" ? "Начать передачу" : "Скачать"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

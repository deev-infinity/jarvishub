import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useState } from "react";
import {
  Copy,
  FolderOpen,
  Globe,
  HardDriveUpload,
  KeyRound,
  Plus,
  QrCode,
  RefreshCw,
  Send,
  Shield,
  ShieldAlert,
  Smartphone,
  Trash2,
  Wifi,
  X,
} from "lucide-react";
import { getSetting, saveSetting } from "../services/database";
import {
  copyToClipboard,
  createAccessProfile,
  deleteAccessProfile,
  listMobileDrops,
  toggleAccessProfile,
} from "../services/tauri";
import { useJarvisStore } from "../store/useJarvisStore";
import type { AccessProfile, MobileDropItem } from "../types";

export function MobileAccessModal({ onClose }: { onClose: () => void }) {
  const {
    deviceInfo,
    networkSettings,
    nodes,
    accessProfiles,
    refreshAccessProfiles,
    regenerateMobileAccessPin,
    pushFilesToMobile,
    pushToast,
  } = useJarvisStore();

  const [urlMode, setUrlMode] = useState<"lan" | "external">("lan");
  const [externalUrl, setExternalUrl] = useState("");
  const [selectedProfileId, setSelectedProfileId] = useState<number | null>(null);
  const [mobileDrops, setMobileDrops] = useState<MobileDropItem[]>([]);

  const [newName, setNewName] = useState("");
  const [newRole, setNewRole] = useState<"guest" | "backup" | "admin">("guest");
  const [selectedNodeIds, setSelectedNodeIds] = useState<number[]>([]);
  const [targetDir, setTargetDir] = useState("");
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    void refreshAccessProfiles();
    void getSetting("mobile_external_base_url").then((val) => {
      if (val) setExternalUrl(val);
    });
    void listMobileDrops()
      .then((list) => setMobileDrops(list))
      .catch(() => {});
  }, [refreshAccessProfiles]);

  useEffect(() => {
    if (!targetDir && networkSettings?.defaultTransferDir) {
      setTargetDir(networkSettings.defaultTransferDir);
    }
  }, [networkSettings, targetDir]);

  useEffect(() => {
    if (
      accessProfiles.length > 0 &&
      (selectedProfileId === null ||
        !accessProfiles.some((p) => p.id === selectedProfileId))
    ) {
      setSelectedProfileId(accessProfiles[0].id);
    }
  }, [accessProfiles, selectedProfileId]);

  const lanBaseUrl = `http://${deviceInfo?.localIp ?? "127.0.0.1"}:${
    networkSettings?.serverPort ?? 47821
  }`;
  const cleanExternal = externalUrl.trim().replace(/\/+$/, "");
  const effectiveBaseUrl =
    urlMode === "external" && cleanExternal ? cleanExternal : lanBaseUrl;

  const selectedProfile: AccessProfile | null =
    accessProfiles.find((p) => p.id === selectedProfileId) ??
    accessProfiles[0] ??
    null;

  const mobilePin = networkSettings?.mobilePin ?? "";
  const qrParams = new URLSearchParams();
  if (selectedProfile) {
    qrParams.set("token", selectedProfile.token);
    if (selectedProfile.role === "admin" && mobilePin) {
      qrParams.set("pin", mobilePin);
    }
  }
  qrParams.set("lan", lanBaseUrl);
  if (cleanExternal) {
    qrParams.set("ext", cleanExternal);
  }
  const qrLink = `${effectiveBaseUrl}/mobile?${qrParams.toString()}`;

  const handlePushFilesToPhone = async () => {
    try {
      const picked = await openDialog({
        multiple: true,
        directory: false,
        title: "Выберите файл(ы) для отправки на iPhone / iPad",
      });
      if (!picked) return;
      const paths = Array.isArray(picked) ? picked : [picked];
      if (paths.length === 0) return;
      await pushFilesToMobile(paths);
      const updated = await listMobileDrops().catch(() => []);
      setMobileDrops(updated);
    } catch (err) {
      pushToast({
        type: "error",
        title: "Не удалось отправить файл на телефон",
        description: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const toggleNodeSelection = (id: number) => {
    setSelectedNodeIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handlePickBackupDir = async () => {
    try {
      const chosen = await openDialog({
        directory: true,
        multiple: false,
        title: "Выберите папку или внешний SSD для бэкапа с iPhone",
      });
      if (typeof chosen === "string" && chosen.trim()) {
        setTargetDir(chosen.trim());
      }
    } catch (err) {
      pushToast({
        type: "error",
        title: "Не удалось выбрать папку",
        description: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || creating) return;
    if (newRole !== "admin" && selectedNodeIds.length === 0) {
      pushToast({
        type: "warning",
        title: "Выберите разделы",
        description:
          newRole === "backup"
            ? "Отметьте раздел хаба, куда привязывать загруженные с iPhone файлы."
            : "Для гостевого профиля отметьте хотя бы один раздел.",
      });
      return;
    }
    setCreating(true);
    try {
      const created = await createAccessProfile(
        newName.trim(),
        newRole,
        newRole === "admin" ? [] : selectedNodeIds,
        newRole === "backup" ? targetDir.trim() || null : null
      );
      await refreshAccessProfiles();
      setSelectedProfileId(created.id);
      setNewName("");
      setSelectedNodeIds([]);
      pushToast({
        type: "success",
        title: "Профиль доступа создан",
        description: `${created.name} (${created.role})`,
      });
    } catch (err) {
      pushToast({
        type: "error",
        title: "Ошибка создания профиля",
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setCreating(false);
    }
  };

  const handleToggleActive = async (profile: AccessProfile) => {
    try {
      await toggleAccessProfile(profile.id, !profile.isActive);
      await refreshAccessProfiles();
    } catch (err) {
      pushToast({
        type: "error",
        title: "Ошибка изменения статуса",
        description: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleDelete = async (profile: AccessProfile) => {
    try {
      await deleteAccessProfile(profile.id);
      await refreshAccessProfiles();
      pushToast({
        type: "info",
        title: "Токен доступа удалён",
        description: profile.name,
      });
    } catch (err) {
      pushToast({
        type: "error",
        title: "Ошибка удаления профиля",
        description: err instanceof Error ? err.message : String(err),
      });
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-xl bg-[#12151C] border border-[#1F2430] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#1F2430]">
          <div className="flex items-center gap-2.5">
            <QrCode className="w-4 h-4 text-sky-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              Мобильный пульт (PWA) и QR-доступ (RBAC)
            </h3>
          </div>
          <button
            onClick={onClose}
            className="text-slate-500 hover:text-slate-200 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Profiles list + Create form */}
          <div className="lg:col-span-7 space-y-4">
            <div className="space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Профили доступа ({accessProfiles.length})
              </h4>

              <div className="space-y-2">
                {accessProfiles.map((p) => {
                  const isSelected = selectedProfile?.id === p.id;
                  return (
                    <div
                      key={p.id}
                      onClick={() => setSelectedProfileId(p.id)}
                      className={`rounded-lg border p-3 cursor-pointer transition-all ${
                        isSelected
                          ? "bg-sky-500/10 border-sky-500/45"
                          : "bg-[#0B0D10] border-[#1F2430] hover:border-[#2E3648]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          {p.role === "admin" ? (
                            <Shield className="w-4 h-4 text-sky-400 shrink-0" />
                          ) : p.role === "backup" ? (
                            <HardDriveUpload className="w-4 h-4 text-amber-400 shrink-0" />
                          ) : (
                            <ShieldAlert className="w-4 h-4 text-emerald-400 shrink-0" />
                          )}
                          <span className="text-xs font-semibold text-slate-100 truncate">
                            {p.name}
                          </span>
                          <span
                            className={`text-[10px] font-mono uppercase px-1.5 py-0.5 rounded ${
                              p.role === "admin"
                                ? "bg-sky-500/15 text-sky-300"
                                : p.role === "backup"
                                ? "bg-amber-500/15 text-amber-300"
                                : "bg-emerald-500/15 text-emerald-300"
                            }`}
                          >
                            {p.role}
                          </span>
                        </div>

                        <div
                          className="flex items-center gap-2 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => void handleToggleActive(p)}
                            className={`px-2 py-0.5 rounded text-[10px] font-medium border transition-colors ${
                              p.isActive
                                ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-300"
                                : "bg-rose-500/15 border-rose-500/35 text-rose-300"
                            }`}
                          >
                            {p.isActive ? "Активен" : "Отключён"}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(p)}
                            title="Удалить профиль"
                            className="p-1 rounded hover:bg-rose-500/15 text-slate-500 hover:text-rose-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <p className="mt-1 text-[10px] font-mono text-slate-500 truncate">
                        Токен: {p.token.slice(0, 12)}... •{" "}
                        {p.role === "admin"
                          ? "Полный доступ"
                          : p.role === "backup"
                          ? `Бэкап → ${p.targetDir || "папка по умолчанию"}`
                          : `Разделы: ${p.allowedNodeIdsJson}`}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Create New Profile */}
            <form
              onSubmit={handleCreate}
              className="rounded-xl bg-[#0B0D10] border border-[#1F2430] p-4 space-y-3"
            >
              <div className="text-xs font-semibold text-slate-200">
                Создать новый QR-профиль
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Имя (например: iPhone Жена)"
                  className="sm:col-span-2 rounded-lg bg-[#12151C] border border-[#1F2430] px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-sky-500/60"
                />
                <select
                  value={newRole}
                  onChange={(e) =>
                    setNewRole(
                      e.target.value as "guest" | "backup" | "admin"
                    )
                  }
                  className="rounded-lg bg-[#12151C] border border-[#1F2430] px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none"
                >
                  <option value="guest">Guest (Просмотр)</option>
                  <option value="backup">Backup (Выгрузка на SSD)</option>
                  <option value="admin">Admin (Полный)</option>
                </select>
              </div>

              {newRole === "backup" && (
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Целевая папка / SSD на сервере:
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={targetDir}
                      onChange={(e) => setTargetDir(e.target.value)}
                      placeholder="/Volumes/MySSD/iPhoneBackup"
                      className="flex-1 min-w-0 rounded-lg bg-[#12151C] border border-[#1F2430] px-2.5 py-1.5 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-sky-500/60"
                    />
                    <button
                      type="button"
                      onClick={() => void handlePickBackupDir()}
                      className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] bg-[#171B24] hover:bg-[#1F2430] border border-[#1F2430] text-amber-300"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      SSD / Папка
                    </button>
                  </div>
                </div>
              )}

              {newRole !== "admin" && (
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1.5">
                    {newRole === "backup"
                      ? "Разрешённые разделы для загрузки и просмотра бэкапов:"
                      : "Разрешённые разделы для Guest:"}
                  </label>
                  <div className="max-h-36 overflow-y-auto grid grid-cols-2 gap-1.5 p-2 rounded-lg bg-[#12151C] border border-[#1F2430]">
                    {nodes.map((n) => {
                      const checked = selectedNodeIds.includes(n.id);
                      const prefix = n.parent_id !== null ? "↳ " : "";
                      return (
                        <label
                          key={n.id}
                          className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer hover:text-sky-300"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleNodeSelection(n.id)}
                            className="accent-sky-400"
                          />
                          <span className="truncate">
                            {prefix}
                            {n.title}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={!newName.trim() || creating}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-sky-400 hover:bg-sky-300 text-slate-950 disabled:opacity-40 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Создать токен
                </button>
              </div>
            </form>
          </div>

          {/* Right: QR Preview + Dual-URL Base Switch */}
          <div className="lg:col-span-5 flex flex-col items-center justify-between rounded-xl bg-[#0B0D10] border border-[#1F2430] p-4 space-y-4">
            <div className="w-full space-y-2.5">
              {/* LAN IP + 6-digit Pairing PIN */}
              <div className="rounded-lg bg-[#12151C] border border-[#1F2430] p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-sky-400 truncate">
                    <Smartphone className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Адрес и PIN для iPhone / iPad</span>
                  </span>
                  <span className="text-[10px] font-mono text-slate-400 shrink-0">
                    :{networkSettings?.serverPort ?? 47821}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 bg-[#0B0D10] border border-[#1F2430] rounded px-2 py-1 min-w-0">
                  <span className="text-[11px] font-mono text-slate-200 truncate">
                    {lanBaseUrl}/mobile
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      void copyToClipboard(`${lanBaseUrl}/mobile`).then(() =>
                        pushToast({ type: "success", title: "LAN-адрес скопирован" })
                      );
                    }}
                    title="Копировать адрес"
                    className="text-slate-400 hover:text-sky-300 shrink-0"
                  >
                    <Copy className="w-3 h-3" />
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2 bg-[#0B0D10] border border-[#1F2430] rounded px-2 py-1">
                  <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-400">
                    <KeyRound className="w-3 h-3 text-amber-400 shrink-0" />
                    PIN спаривания:
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-mono font-bold tracking-widest text-amber-300">
                      {mobilePin || "------"}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (!mobilePin) return;
                        void copyToClipboard(mobilePin).then(() =>
                          pushToast({ type: "success", title: "PIN скопирован" })
                        );
                      }}
                      title="Копировать PIN"
                      className="p-1 rounded hover:bg-[#171B24] text-slate-400 hover:text-amber-300"
                    >
                      <Copy className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void regenerateMobileAccessPin()}
                      title="Сгенерировать новый 6-значный PIN"
                      className="p-1 rounded hover:bg-[#171B24] text-slate-400 hover:text-sky-300"
                    >
                      <RefreshCw className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              </div>

              <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Стартовый URL для QR-кода
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setUrlMode("lan")}
                  className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[11px] font-medium border ${
                    urlMode === "lan"
                      ? "bg-sky-500/15 border-sky-500/40 text-sky-300"
                      : "bg-[#12151C] border-[#1F2430] text-slate-400"
                  }`}
                >
                  <Wifi className="w-3.5 h-3.5" />
                  Wi-Fi IP (дома)
                </button>
                <button
                  type="button"
                  onClick={() => setUrlMode("external")}
                  className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[11px] font-medium border ${
                    urlMode === "external"
                      ? "bg-sky-500/15 border-sky-500/40 text-sky-300"
                      : "bg-[#12151C] border-[#1F2430] text-slate-400"
                  }`}
                >
                  <Globe className="w-3.5 h-3.5" />
                  Tailscale (везде)
                </button>
              </div>

              <div>
                <label className="block text-[10px] text-slate-500 mb-1">
                  Второй адрес (Tailscale IP/MagicDNS — работает дома и с улицы):
                </label>
                <input
                  type="text"
                  value={externalUrl}
                  onChange={(e) => {
                    setExternalUrl(e.target.value);
                    void saveSetting("mobile_external_base_url", e.target.value);
                  }}
                  placeholder="http://100.x.y.z:47821"
                  className="w-full rounded-lg bg-[#12151C] border border-[#1F2430] px-2.5 py-1.5 text-[11px] font-mono text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-sky-500/60"
                />
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-white shadow-lg">
              <QRCodeSVG value={qrLink} size={172} level="M" />
            </div>

            <div className="w-full space-y-2 text-center">
              <p className="text-xs font-medium text-slate-200">
                {selectedProfile
                  ? `${selectedProfile.name} (${selectedProfile.role})`
                  : "Откройте в Safari на iPhone"}
              </p>
              <p className="text-[10px] text-slate-400 leading-relaxed">
                Оба адреса (LAN + Tailscale) сохраняются в PWA автоматически. В
                Safari нажмите «Поделиться → На экран «Домой»».
              </p>
              <p className="text-[10px] font-mono text-slate-500 break-all">
                {qrLink}
              </p>
              <button
                type="button"
                onClick={() => {
                  void copyToClipboard(qrLink).then(() =>
                    pushToast({
                      type: "success",
                      title: "Ссылка скопирована",
                    })
                  );
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#171B24] hover:bg-[#1F2430] border border-[#1F2430] text-sky-300 transition-colors"
              >
                <Copy className="w-3.5 h-3.5" />
                Копировать ссылку для Safari
              </button>

              <div className="pt-2 border-t border-[#1F2430] space-y-1.5 text-left">
                <button
                  type="button"
                  onClick={() => void handlePushFilesToPhone()}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 transition-colors"
                >
                  <Send className="w-3.5 h-3.5" />
                  Отправить файл на телефон (PWA)
                </button>
                {mobileDrops.length > 0 && (
                  <div className="text-[10px] text-slate-400 truncate">
                    В очереди на телефон: {mobileDrops.length} (последний: {mobileDrops[0].name})
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

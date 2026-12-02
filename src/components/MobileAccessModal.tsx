import { QRCodeSVG } from "qrcode.react";
import { useEffect, useState } from "react";
import {
  Copy,
  Globe,
  Plus,
  QrCode,
  Shield,
  ShieldAlert,
  Trash2,
  Wifi,
  X,
} from "lucide-react";
import { getSetting, saveSetting } from "../services/database";
import {
  copyToClipboard,
  createAccessProfile,
  deleteAccessProfile,
  toggleAccessProfile,
} from "../services/tauri";
import { useJarvisStore } from "../store/useJarvisStore";
import type { AccessProfile } from "../types";

export function MobileAccessModal({ onClose }: { onClose: () => void }) {
  const {
    deviceInfo,
    networkSettings,
    nodes,
    accessProfiles,
    refreshAccessProfiles,
    pushToast,
  } = useJarvisStore();

  const [urlMode, setUrlMode] = useState<"lan" | "external">("lan");
  const [externalUrl, setExternalUrl] = useState("");
  const [selectedProfileId, setSelectedProfileId] = useState<number | null>(null);

  const [newName, setNewName] = useState("");
  const [newRole, setNewRole] = useState<"admin" | "guest">("guest");
  const [selectedNodeIds, setSelectedNodeIds] = useState<number[]>([]);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    void refreshAccessProfiles();
    void getSetting("mobile_external_base_url").then((val) => {
      if (val) setExternalUrl(val);
    });
  }, [refreshAccessProfiles]);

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

  const qrLink = selectedProfile
    ? `${effectiveBaseUrl}/mobile?token=${selectedProfile.token}`
    : `${effectiveBaseUrl}/mobile`;

  const toggleNodeSelection = (id: number) => {
    setSelectedNodeIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || creating) return;
    if (newRole === "guest" && selectedNodeIds.length === 0) {
      pushToast({
        type: "warning",
        title: "Выберите разделы",
        description: "Для гостевого профиля отметьте хотя бы один раздел.",
      });
      return;
    }
    setCreating(true);
    try {
      const created = await createAccessProfile(
        newName.trim(),
        newRole,
        newRole === "admin" ? [] : selectedNodeIds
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
                  placeholder="Имя (например: iPad Семья)"
                  className="sm:col-span-2 rounded-lg bg-[#12151C] border border-[#1F2430] px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-sky-500/60"
                />
                <select
                  value={newRole}
                  onChange={(e) =>
                    setNewRole(e.target.value as "admin" | "guest")
                  }
                  className="rounded-lg bg-[#12151C] border border-[#1F2430] px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none"
                >
                  <option value="guest">Guest (Медиа)</option>
                  <option value="admin">Admin (Полный)</option>
                </select>
              </div>

              {newRole === "guest" && (
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1.5">
                    Разрешённые разделы для Guest:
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

          {/* Right: QR Preview + Base URL Switch */}
          <div className="lg:col-span-5 flex flex-col items-center justify-between rounded-xl bg-[#0B0D10] border border-[#1F2430] p-4 space-y-4">
            <div className="w-full space-y-2">
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Адрес для QR-кода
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
                  Wi-Fi IP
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
                  Tailscale / URL
                </button>
              </div>

              {urlMode === "external" && (
                <input
                  type="text"
                  value={externalUrl}
                  onChange={(e) => {
                    setExternalUrl(e.target.value);
                    void saveSetting("mobile_external_base_url", e.target.value);
                  }}
                  placeholder="https://macbook.tailnet.ts.net:47821"
                  className="w-full rounded-lg bg-[#12151C] border border-[#1F2430] px-2.5 py-1.5 text-[11px] font-mono text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-sky-500/60"
                />
              )}
            </div>

            <div className="p-3.5 rounded-xl bg-white shadow-lg">
              <QRCodeSVG value={qrLink} size={180} level="M" />
            </div>

            <div className="w-full space-y-2 text-center">
              <p className="text-xs font-medium text-slate-200">
                {selectedProfile
                  ? `${selectedProfile.name} (${selectedProfile.role})`
                  : "Откройте в Safari на iPhone"}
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
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

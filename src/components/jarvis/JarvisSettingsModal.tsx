import { useEffect, useState } from "react";
import { Eye, EyeOff, KeyRound, Sparkles, X } from "lucide-react";
import { getSetting, saveSetting } from "../../services/database";
import { useJarvisStore } from "../../store/useJarvisStore";

const DEFAULT_MODEL = "gemini-3.5-flash-lite";

const MODEL_OPTIONS = [
  "gemini-3.5-flash-lite",
  "gemini-2.5-flash",
  "gemini-2.5-pro",
  "gemini-2.0-flash",
];

export function JarvisSettingsModal({ onClose }: { onClose: () => void }) {
  const pushToast = useJarvisStore((s) => s.pushToast);

  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState(DEFAULT_MODEL);
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void Promise.all([
      getSetting("gemini_api_key"),
      getSetting("gemini_model"),
    ]).then(([savedKey, savedModel]) => {
      if (savedKey) setApiKey(savedKey);
      if (savedModel && savedModel.trim()) setModel(savedModel.trim());
    });
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      await saveSetting("gemini_api_key", apiKey.trim());
      await saveSetting("gemini_model", model.trim() || DEFAULT_MODEL);
      pushToast({
        type: "success",
        title: "Настройки Джарвиса сохранены",
        description: apiKey.trim()
          ? `Модель: ${model.trim() || DEFAULT_MODEL}`
          : "API-ключ очищен — активен локальный offline-парсер.",
      });
      onClose();
    } catch (err) {
      pushToast({
        type: "error",
        title: "Ошибка сохранения настроек",
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-xl bg-[#12151C] border border-[#1F2430] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#1F2430]">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-sky-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              Настройки Джарвиса (Gemini API)
            </h3>
          </div>
          <button
            onClick={onClose}
            className="text-slate-500 hover:text-slate-200 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-5 space-y-4">
          <div className="rounded-lg bg-[#0B0D10] border border-[#1F2430] p-3 text-[11px] text-slate-400 leading-relaxed">
            API-ключ сохраняется только локально в вашей базе SQLite (
            <code className="text-sky-300">app_settings</code>). Без ключа
            Джарвис работает через локальный offline-парсер быстрых команд.
          </div>

          <div>
            <label className="flex items-center gap-1.5 text-xs font-medium text-slate-400 mb-1.5">
              <KeyRound className="w-3.5 h-3.5 text-sky-400" />
              Gemini API Key
            </label>
            <div className="flex gap-1.5">
              <input
                type={showKey ? "text" : "password"}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="Вставьте ваш Gemini API ключ..."
                className="flex-1 rounded-lg bg-[#0B0D10] border border-[#1F2430] px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-sky-500/60"
              />
              <button
                type="button"
                onClick={() => setShowKey((prev) => !prev)}
                className="px-2.5 rounded-lg bg-[#171B24] hover:bg-[#1F2430] border border-[#1F2430] text-slate-400 hover:text-slate-200"
                title={showKey ? "Скрыть ключ" : "Показать ключ"}
              >
                {showKey ? (
                  <EyeOff className="w-3.5 h-3.5" />
                ) : (
                  <Eye className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1.5">
              Модель Gemini
            </label>
            <select
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className="w-full rounded-lg bg-[#0B0D10] border border-[#1F2430] px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-sky-500/60"
            >
              {MODEL_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg text-xs font-medium text-slate-300 bg-[#171B24] hover:bg-[#1F2430] border border-[#1F2430]"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-1.5 rounded-lg text-xs font-medium text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:opacity-40 transition-colors"
            >
              {saving ? "Сохранение..." : "Сохранить"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

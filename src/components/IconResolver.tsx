import {
  BookOpen,
  Briefcase,
  Clapperboard,
  Cpu,
  File,
  FileArchive,
  FileAudio,
  FileCode2,
  FileImage,
  FileJson,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Film,
  Folder,
  FolderGit2,
  GraduationCap,
  Headphones,
  Image,
  Layers,
  Music,
  Terminal,
  Video,
  Wrench,
} from "lucide-react";
import type { ItemType } from "../types";

export function NodeIcon({
  icon,
  className = "w-4 h-4",
}: {
  icon: string;
  className?: string;
}) {
  switch (icon) {
    case "cpu":
      return <Cpu className={className} />;
    case "folder-git-2":
      return <FolderGit2 className={className} />;
    case "wrench":
      return <Wrench className={className} />;
    case "book-open":
      return <BookOpen className={className} />;
    case "graduation-cap":
      return <GraduationCap className={className} />;
    case "film":
      return <Film className={className} />;
    case "music":
      return <Music className={className} />;
    case "clapperboard":
      return <Clapperboard className={className} />;
    case "image":
      return <Image className={className} />;
    case "headphones":
      return <Headphones className={className} />;
    case "video":
      return <Video className={className} />;
    case "briefcase":
      return <Briefcase className={className} />;
    case "terminal":
      return <Terminal className={className} />;
    case "layers":
      return <Layers className={className} />;
    default:
      return <Folder className={className} />;
  }
}

export function ItemTypeIcon({
  itemType,
  extension,
  name,
  className = "w-5 h-5",
}: {
  itemType: ItemType;
  extension?: string | null;
  name: string;
  className?: string;
}) {
  if (itemType === "folder") {
    return <Folder className={`${className} text-sky-400`} />;
  }

  const ext =
    extension?.toLowerCase() ??
    (name.includes(".") ? name.split(".").pop()?.toLowerCase() ?? "" : "");

  if (
    [
      "ts",
      "tsx",
      "js",
      "jsx",
      "rs",
      "py",
      "go",
      "java",
      "c",
      "cpp",
      "h",
      "cs",
      "swift",
      "kt",
      "sh",
      "zsh",
      "html",
      "css",
      "scss",
      "sql",
    ].includes(ext)
  ) {
    return <FileCode2 className={`${className} text-cyan-400`} />;
  }

  if (["json", "yaml", "yml", "toml", "xml", "env"].includes(ext)) {
    return <FileJson className={`${className} text-amber-400`} />;
  }

  if (["md", "txt", "doc", "docx", "pdf", "rtf"].includes(ext)) {
    return <FileText className={`${className} text-slate-300`} />;
  }

  if (["csv", "xlsx", "xls", "numbers"].includes(ext)) {
    return <FileSpreadsheet className={`${className} text-emerald-400`} />;
  }

  if (
    ["png", "jpg", "jpeg", "gif", "webp", "svg", "heic", "bmp", "ico"].includes(
      ext
    )
  ) {
    return <FileImage className={`${className} text-violet-400`} />;
  }

  if (["mp3", "wav", "flac", "aac", "ogg", "m4a"].includes(ext)) {
    return <FileAudio className={`${className} text-pink-400`} />;
  }

  if (["mp4", "mov", "mkv", "avi", "webm"].includes(ext)) {
    return <FileVideo className={`${className} text-indigo-400`} />;
  }

  if (["zip", "tar", "gz", "7z", "rar", "dmg", "pkg"].includes(ext)) {
    return <FileArchive className={`${className} text-orange-400`} />;
  }

  return <File className={`${className} text-slate-400`} />;
}

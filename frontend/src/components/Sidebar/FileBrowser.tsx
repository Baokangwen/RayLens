import React, { useMemo, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  FileImage,
  Folder,
  FolderUp,
  RefreshCw,
  Search,
} from 'lucide-react'
import { useViewerStore } from '../../store/useViewerStore'

interface FileBrowserProps {
  collapsed: boolean
  onToggleCollapse: () => void
  onNavigateDir: (dir: string) => void
  onSelectFile: (path: string) => void
  onRefresh: () => void
}

export const FileBrowser: React.FC<FileBrowserProps> = ({
  collapsed,
  onToggleCollapse,
  onNavigateDir,
  onSelectFile,
  onRefresh,
}) => {
  const [filter, setFilter] = useState('')
  const currentDir = useViewerStore((s) => s.currentDir)
  const parentDir = useViewerStore((s) => s.parentDir)
  const directories = useViewerStore((s) => s.directories)
  const files = useViewerStore((s) => s.files)
  const currentPath = useViewerStore((s) => s.currentPath)

  const filteredFiles = useMemo(() => {
    const q = filter.trim().toLowerCase()
    if (!q) return files
    return files.filter((f) => f.name.toLowerCase().includes(q))
  }, [files, filter])

  if (collapsed) {
    return (
      <aside className="w-9 shrink-0 bg-slate-900 border-r border-slate-800 flex flex-col items-center py-2">
        <button
          onClick={onToggleCollapse}
          className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-100"
          title="Expand File Browser"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </aside>
    )
  }

  return (
    <aside className="w-60 shrink-0 bg-slate-900 border-r border-slate-800 flex flex-col h-full">
      {/* Header */}
      <div className="h-9 px-2.5 flex items-center justify-between border-b border-slate-800">
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
          Dataset Browser
        </span>
        <div className="flex items-center gap-1">
          <button
            onClick={onRefresh}
            className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-100"
            title="Refresh directory"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onToggleCollapse}
            className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-100"
            title="Collapse sidebar"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Current directory path */}
      <div className="px-2.5 py-1.5 bg-slate-950/60 border-b border-slate-800 flex items-center gap-1.5 text-xs font-mono text-slate-400 truncate">
        <span className="truncate" title={currentDir || '/'}>
          /{currentDir}
        </span>
      </div>

      {/* Search filter */}
      <div className="p-2 border-b border-slate-800">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter .cbf files..."
            className="w-full bg-slate-950 border border-slate-700/80 rounded pl-7 pr-2 py-1 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-sky-500"
          />
        </div>
      </div>

      {/* Directory & File list */}
      <div className="flex-1 overflow-y-auto py-1 text-xs">
        {parentDir !== null && (
          <button
            onClick={() => onNavigateDir(parentDir)}
            className="w-full px-2.5 py-1.5 flex items-center gap-2 hover:bg-slate-800/80 text-slate-300 text-left"
          >
            <FolderUp className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="font-mono">..</span>
          </button>
        )}

        {directories.map((d) => {
          const nextDir = currentDir ? `${currentDir}/${d}` : d
          return (
            <button
              key={d}
              onClick={() => onNavigateDir(nextDir)}
              className="w-full px-2.5 py-1.5 flex items-center gap-2 hover:bg-slate-800/80 text-slate-200 text-left"
            >
              <Folder className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span className="truncate">{d}</span>
            </button>
          )
        })}

        {filteredFiles.length > 0 && (
          <div className="px-2.5 pt-2 pb-1 text-[10px] uppercase tracking-wider text-slate-500">
            Frames ({filteredFiles.length})
          </div>
        )}

        {filteredFiles.map((file) => {
          const active = file.path === currentPath
          return (
            <button
              key={file.path}
              onClick={() => onSelectFile(file.path)}
              className={`w-full px-2.5 py-1 flex items-center gap-2 text-left font-mono transition-colors ${
                active
                  ? 'bg-sky-600/30 text-sky-300 border-l-2 border-sky-400'
                  : 'text-slate-300 hover:bg-slate-800/70 border-l-2 border-transparent'
              }`}
              title={file.name}
            >
              <FileImage className="w-3.5 h-3.5 shrink-0 opacity-75" />
              <span className="truncate">{file.name}</span>
            </button>
          )
        })}

        {directories.length === 0 && filteredFiles.length === 0 && (
          <div className="px-3 py-6 text-center text-slate-500">No .cbf files found</div>
        )}
      </div>
    </aside>
  )
}

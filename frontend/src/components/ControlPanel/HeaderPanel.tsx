import React, { useState } from 'react'
import { AlertTriangle, FileText, X } from 'lucide-react'
import { useViewerStore } from '../../store/useViewerStore'

export const HeaderPanel: React.FC = () => {
  const [showRaw, setShowRaw] = useState(false)
  const header = useViewerStore((s) => s.header)

  if (!header) {
    return (
      <div className="text-xs text-slate-500 py-4 text-center">
        No frame loaded
      </div>
    )
  }

  const { metadata: m, stats } = header

  const rows: [string, string][] = [
    ['Dimensions', `${header.orig_width} × ${header.orig_height} px`],
    ['Wavelength', m.wavelength != null ? `${m.wavelength.toFixed(5)} Å` : '--'],
    ['Distance', m.detector_distance != null ? `${(m.detector_distance * 1000).toFixed(2)} mm` : '--'],
    [
      'Beam Center',
      m.beam_x != null && m.beam_y != null
        ? `(${m.beam_x.toFixed(1)}, ${m.beam_y.toFixed(1)}) px`
        : '--',
    ],
    [
      'Pixel Size',
      m.pixel_size_x != null ? `${(m.pixel_size_x * 1e6).toFixed(1)} µm` : '--',
    ],
    ['Exposure', m.exposure_time != null ? `${m.exposure_time.toFixed(4)} s` : '--'],
    [
      'Oscillation',
      m.start_angle != null
        ? `${m.start_angle.toFixed(2)}° (Δ ${m.angle_increment?.toFixed(2) ?? '--'}°)`
        : '--',
    ],
    [
      'Transmission',
      m.filter_transmission != null ? `${(m.filter_transmission * 100).toFixed(1)}%` : '--',
    ],
    ['Count Cutoff', m.count_cutoff != null ? m.count_cutoff.toLocaleString() : '--'],
    ['Valid Range', `${stats.min_valid} – ${stats.max_valid.toLocaleString()}`],
    ['P99 / P99.5', `${stats.p99.toFixed(1)} / ${stats.p995.toFixed(1)}`],
  ]

  return (
    <div className="space-y-2.5 text-xs">
      {stats.overload_count > 0 && (
        <div className="flex items-center gap-2 px-2.5 py-1.5 rounded bg-red-950/70 border border-red-700/70 text-red-200">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
          <span>
            <strong>{stats.overload_count}</strong> overloaded pixel
            {stats.overload_count > 1 ? 's' : ''} detected
          </span>
        </div>
      )}

      <div className="bg-slate-950 border border-slate-800 rounded divide-y divide-slate-800/80">
        {rows.map(([label, value]) => (
          <div key={label} className="px-2.5 py-1 flex items-center justify-between gap-2">
            <span className="text-slate-400">{label}</span>
            <span className="font-mono text-slate-200 text-right">{value}</span>
          </div>
        ))}
      </div>

      <button
        onClick={() => setShowRaw(true)}
        className="w-full py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center gap-1.5 font-medium"
      >
        <FileText className="w-3.5 h-3.5" />
        View Full miniCBF Header
      </button>

      {showRaw && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-6">
          <div className="bg-slate-900 border border-slate-700 rounded-lg shadow-2xl w-full max-w-2xl max-h-[80vh] flex flex-col">
            <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between">
              <span className="font-semibold text-sm text-slate-100">
                Raw miniCBF Header — {header.path}
              </span>
              <button
                onClick={() => setShowRaw(false)}
                className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <pre className="p-4 overflow-auto font-mono text-xs text-slate-300 whitespace-pre-wrap leading-relaxed">
              {header.raw_header || '(Empty header)'}
            </pre>
          </div>
        </div>
      )}
    </div>
  )
}

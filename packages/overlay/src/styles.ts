export const OVERLAY_STYLES = `
:host {
  all: initial;
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 2147483640;
  font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  font-size: 13px;
  line-height: 1.45;
  color: #18181b;
  -webkit-font-smoothing: antialiased;
  box-sizing: border-box;
}

*, *::before, *::after {
  box-sizing: border-box;
}

button, input, textarea, select {
  font-family: inherit;
  font-size: inherit;
  line-height: inherit;
  margin: 0;
}

button {
  cursor: pointer;
  border: none;
  background: none;
  padding: 0;
  color: inherit;
}

button:disabled {
  cursor: not-allowed;
  opacity: 0.55;
}

.ars-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace;
}

/* Layer 1: Pins & Region Outlines */
.ars-pins-layer {
  position: fixed;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
  z-index: 10;
}

.ars-pin-box {
  position: fixed;
  pointer-events: none;
  border-radius: 6px;
  transition: box-shadow 180ms ease, border-color 180ms ease;
}

.ars-pin-box.is-region {
  border-width: 2px;
  border-style: dashed;
}

.ars-pin-box.is-element.is-selected,
.ars-pin-box.is-element.is-pulsing {
  border-width: 2px;
  border-style: solid;
}

.ars-pin-box.is-status-open {
  border-color: #2563eb;
  background: rgba(37, 99, 235, 0.06);
}

.ars-pin-box.is-status-in_progress {
  border-color: #d97706;
  background: rgba(217, 119, 6, 0.07);
}

.ars-pin-box.is-status-resolved {
  border-color: #10b981;
  background: rgba(16, 185, 129, 0.05);
}

.ars-pin-box.is-element:not(.is-selected):not(.is-pulsing) {
  border-color: transparent;
  background: transparent;
}

.ars-pin-box.is-pulsing {
  animation: ars-box-pulse 0.8s ease-in-out 3;
}

@keyframes ars-box-pulse {
  0%, 100% {
    box-shadow: 0 0 0 0 rgba(37, 99, 235, 0.55);
  }
  50% {
    box-shadow: 0 0 0 6px rgba(37, 99, 235, 0);
  }
}

.ars-pin-badge {
  position: absolute;
  top: -13px;
  right: -13px;
  min-width: 26px;
  height: 26px;
  padding: 0 6px;
  border-radius: 9999px 9999px 9999px 4px;
  border: 2px solid #ffffff;
  color: #ffffff;
  font-size: 11px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 4px 12px rgba(9, 9, 11, 0.28);
  pointer-events: auto;
  transition: transform 120ms ease, box-shadow 120ms ease;
}

.ars-pin-box.is-region .ars-pin-badge {
  right: auto;
  left: -13px;
}

.ars-pin-badge:hover {
  transform: scale(1.1);
}

.ars-pin-badge.is-status-open {
  background: #2563eb;
}

.ars-pin-badge.is-status-in_progress {
  background: #d97706;
}

.ars-pin-badge.is-status-resolved {
  background: #10b981;
}

.ars-pin-badge.is-blocker::after {
  content: "";
  position: absolute;
  top: -3px;
  right: -3px;
  width: 8px;
  height: 8px;
  border-radius: 9999px;
  background: #ef4444;
  border: 1.5px solid #ffffff;
}

.ars-pin-badge.is-selected {
  transform: scale(1.14);
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.28), 0 6px 16px rgba(9, 9, 11, 0.32);
}

.ars-pin-badge.is-pulsing {
  animation: ars-pin-pulse 0.75s ease-in-out 3;
}

@keyframes ars-pin-pulse {
  0%, 100% {
    transform: scale(1.1);
    box-shadow: 0 0 0 0 rgba(37, 99, 235, 0.7);
  }
  50% {
    transform: scale(1.26);
    box-shadow: 0 0 0 10px rgba(37, 99, 235, 0);
  }
}

/* Layer 2: Hover Outline & Draft Outline */
.ars-hover-box {
  position: fixed;
  border: 2px solid #2563eb;
  background: rgba(37, 99, 235, 0.08);
  border-radius: 5px;
  pointer-events: none;
  z-index: 20;
  transition: left 50ms ease-out, top 50ms ease-out, width 50ms ease-out, height 50ms ease-out;
}

.ars-hover-label {
  position: absolute;
  left: 0;
  top: -24px;
  background: #18181b;
  color: #ffffff;
  font-size: 11px;
  font-weight: 500;
  padding: 2px 8px;
  border-radius: 5px;
  white-space: nowrap;
  max-width: 300px;
  overflow: hidden;
  text-overflow: ellipsis;
  box-shadow: 0 4px 10px rgba(0, 0, 0, 0.22);
}

.ars-hover-label.is-below {
  top: auto;
  bottom: -24px;
}

.ars-draft-outline {
  position: fixed;
  border: 2px solid #2563eb;
  background: rgba(37, 99, 235, 0.12);
  border-radius: 6px;
  pointer-events: none;
  z-index: 20;
}

.ars-draft-outline.is-region {
  border-style: dashed;
}

/* Layer 3: Region Capture Backdrop */
.ars-region-backdrop {
  position: fixed;
  inset: 0;
  z-index: 30;
  pointer-events: auto;
  cursor: crosshair;
  background: rgba(9, 9, 11, 0.08);
  user-select: none;
}

.ars-region-hint {
  position: fixed;
  top: 18px;
  left: 50%;
  transform: translateX(-50%);
  background: rgba(24, 24, 27, 0.92);
  backdrop-filter: blur(8px);
  color: #fafafa;
  font-size: 12px;
  font-weight: 500;
  padding: 7px 14px;
  border-radius: 9999px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.24);
  pointer-events: none;
  white-space: nowrap;
}

.ars-region-marquee {
  position: fixed;
  border: 2px dashed #2563eb;
  background: rgba(37, 99, 235, 0.14);
  border-radius: 6px;
  pointer-events: none;
}

.ars-region-size {
  position: absolute;
  right: 0;
  bottom: -24px;
  background: #2563eb;
  color: #ffffff;
  font-size: 11px;
  font-weight: 600;
  padding: 2px 7px;
  border-radius: 5px;
  white-space: nowrap;
}

/* Shared Card Surface */
.ars-card {
  position: fixed;
  bottom: 72px;
  right: 16px;
  width: min(410px, calc(100vw - 32px));
  max-height: calc(100vh - 96px);
  overflow-y: auto;
  background: #ffffff;
  border: 1px solid #e4e4e7;
  border-radius: 14px;
  box-shadow: 0 20px 50px rgba(9, 9, 11, 0.22), 0 0 0 1px rgba(9, 9, 11, 0.04);
  padding: 14px;
  pointer-events: auto;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.ars-composer {
  z-index: 50;
}

.ars-detail-card {
  z-index: 40;
}

.ars-drawer {
  z-index: 40;
  width: min(380px, calc(100vw - 32px));
}

.ars-card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.ars-card-title-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.ars-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 9999px;
  white-space: nowrap;
}

.ars-chip-blue {
  background: #eff6ff;
  color: #1d4ed8;
}

.ars-chip-amber {
  background: #fffbeb;
  color: #b45309;
}

.ars-chip-emerald {
  background: #ecfdf5;
  color: #047857;
}

.ars-chip-red {
  background: #fef2f2;
  color: #b91c1c;
}

.ars-chip-zinc {
  background: #f4f4f5;
  color: #52525b;
}

.ars-sublabel {
  font-size: 11.5px;
  color: #71717a;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

.ars-icon-btn {
  width: 26px;
  height: 26px;
  border-radius: 7px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: #71717a;
  flex-shrink: 0;
  transition: background 120ms ease, color 120ms ease;
}

.ars-icon-btn:hover {
  background: #f4f4f5;
  color: #18181b;
}

/* Composer Controls */
.ars-section-label {
  font-size: 11px;
  font-weight: 600;
  color: #71717a;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.ars-pill-row {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.ars-pill-btn {
  font-size: 11.5px;
  font-weight: 500;
  padding: 3px 9px;
  border-radius: 9999px;
  border: 1px solid #e4e4e7;
  background: #fafafa;
  color: #52525b;
  transition: all 100ms ease;
}

.ars-pill-btn:hover {
  border-color: #d4d4d8;
  color: #18181b;
}

.ars-pill-btn.is-active {
  background: #18181b;
  border-color: #18181b;
  color: #ffffff;
}

.ars-pill-btn.is-active-blocker {
  background: #dc2626;
  border-color: #dc2626;
  color: #ffffff;
}

.ars-textarea {
  width: 100%;
  min-height: 76px;
  padding: 9px 11px;
  border-radius: 10px;
  border: 1px solid #e4e4e7;
  background: #fafafa;
  color: #18181b;
  font-size: 13px;
  resize: vertical;
  outline: none;
  transition: border-color 120ms ease, background 120ms ease;
}

.ars-textarea:focus {
  border-color: #2563eb;
  background: #ffffff;
}

.ars-dropzone {
  border: 1.5px dashed #d4d4d8;
  background: #fafafa;
  border-radius: 10px;
  padding: 9px 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  transition: border-color 120ms ease, background 120ms ease;
}

.ars-dropzone.is-dragover {
  border-color: #2563eb;
  background: #eff6ff;
}

.ars-dropzone-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.ars-dropzone-hint {
  font-size: 11.5px;
  color: #71717a;
}

.ars-btn-outline {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  border-radius: 7px;
  border: 1px solid #d4d4d8;
  background: #ffffff;
  color: #18181b;
  font-size: 12px;
  font-weight: 500;
  transition: background 120ms ease, border-color 120ms ease;
}

.ars-btn-outline:hover {
  background: #f4f4f5;
  border-color: #a1a1aa;
}

.ars-btn-primary {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 6px 14px;
  border-radius: 8px;
  background: #18181b;
  color: #ffffff;
  font-size: 12.5px;
  font-weight: 500;
  transition: background 120ms ease;
}

.ars-btn-primary:hover {
  background: #27272a;
}

.ars-btn-success {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 11px;
  border-radius: 7px;
  background: #10b981;
  color: #ffffff;
  font-size: 12px;
  font-weight: 500;
}

.ars-btn-success:hover {
  background: #059669;
}

.ars-btn-danger-ghost {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 5px 10px;
  border-radius: 7px;
  color: #dc2626;
  font-size: 12px;
  font-weight: 500;
}

.ars-btn-danger-ghost:hover {
  background: #fef2f2;
}

.ars-thumbs {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}

.ars-thumb {
  position: relative;
  width: 64px;
  height: 50px;
  border-radius: 7px;
  overflow: hidden;
  border: 1px solid #d4d4d8;
  background: #ffffff;
}

.ars-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  cursor: zoom-in;
}

.ars-thumb-remove {
  position: absolute;
  top: 2px;
  right: 2px;
  width: 17px;
  height: 17px;
  border-radius: 9999px;
  background: rgba(24, 24, 27, 0.8);
  color: #ffffff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.ars-error {
  font-size: 12px;
  color: #dc2626;
  background: #fef2f2;
  border: 1px solid #fecaca;
  padding: 6px 9px;
  border-radius: 8px;
}

.ars-card-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 2px;
}

.ars-kbd-hint {
  font-size: 11px;
  color: #a1a1aa;
}

.ars-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

/* Detail Card */
.ars-detail-content {
  font-size: 13px;
  color: #18181b;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 180px;
  overflow-y: auto;
  background: #fafafa;
  border: 1px solid #f4f4f5;
  border-radius: 8px;
  padding: 8px 10px;
}

.ars-agent-reply {
  font-size: 12px;
  color: #065f46;
  background: #ecfdf5;
  border: 1px solid #a7f3d0;
  border-radius: 8px;
  padding: 8px 10px;
  white-space: pre-wrap;
  word-break: break-word;
}

.ars-agent-reply-title {
  font-size: 11px;
  font-weight: 700;
  color: #047857;
  margin-bottom: 3px;
}

.ars-selector-box {
  font-size: 11px;
  color: #52525b;
  background: #f4f4f5;
  padding: 4px 8px;
  border-radius: 6px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Standalone Drawer List */
.ars-drawer-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 360px;
  overflow-y: auto;
}

.ars-drawer-item {
  text-align: left;
  width: 100%;
  padding: 8px 10px;
  border-radius: 9px;
  border: 1px solid #e4e4e7;
  background: #fafafa;
  display: flex;
  flex-direction: column;
  gap: 4px;
  transition: border-color 120ms ease, background 120ms ease;
}

.ars-drawer-item:hover {
  border-color: #a1a1aa;
  background: #ffffff;
}

.ars-drawer-item.is-selected {
  border-color: #2563eb;
  background: #eff6ff;
}

.ars-drawer-text {
  font-size: 12.5px;
  color: #18181b;
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  word-break: break-word;
}

/* Floating Bottom-Right Toolbar */
.ars-toolbar {
  position: fixed;
  bottom: 16px;
  right: 16px;
  z-index: 60;
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 5px;
  border-radius: 9999px;
  background: rgba(24, 24, 27, 0.94);
  backdrop-filter: blur(10px);
  color: #f4f4f5;
  border: 1px solid rgba(255, 255, 255, 0.14);
  box-shadow: 0 12px 32px rgba(9, 9, 11, 0.34);
}

.ars-toolbar.is-compact {
  padding: 4px;
  gap: 3px;
}

.ars-brand {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0 8px 0 6px;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.02em;
  color: #ffffff;
}

.ars-brand-dot {
  width: 7px;
  height: 7px;
  border-radius: 9999px;
  background: #3b82f6;
  box-shadow: 0 0 8px rgba(59, 130, 246, 0.8);
}

.ars-tb-divider {
  width: 1px;
  height: 18px;
  background: rgba(255, 255, 255, 0.14);
  margin: 0 2px;
}

.ars-tb-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  padding: 0 10px;
  border-radius: 9999px;
  font-size: 12px;
  font-weight: 500;
  color: #d4d4d8;
  transition: background 120ms ease, color 120ms ease;
}

.ars-toolbar.is-compact .ars-tb-btn {
  height: 28px;
  padding: 0 8px;
}

.ars-tb-btn:hover {
  background: rgba(255, 255, 255, 0.11);
  color: #ffffff;
}

.ars-tb-btn.is-active {
  background: #2563eb;
  color: #ffffff;
}

.ars-tb-kbd {
  font-size: 10px;
  opacity: 0.65;
  padding: 0 4px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.1);
}

.ars-tb-count {
  font-size: 10.5px;
  font-weight: 700;
  min-width: 17px;
  height: 17px;
  padding: 0 5px;
  border-radius: 9999px;
  background: rgba(59, 130, 246, 0.25);
  color: #93c5fd;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

/* Lightbox */
.ars-lightbox {
  position: fixed;
  inset: 0;
  z-index: 70;
  background: rgba(9, 9, 11, 0.82);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  pointer-events: auto;
}

.ars-lightbox img {
  max-width: 92vw;
  max-height: 88vh;
  border-radius: 10px;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.5);
  background: #ffffff;
}

.ars-lightbox-close {
  position: fixed;
  top: 18px;
  right: 18px;
  width: 34px;
  height: 34px;
  border-radius: 9999px;
  background: rgba(24, 24, 27, 0.85);
  color: #ffffff;
  border: 1px solid rgba(255, 255, 255, 0.2);
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
`;

export const OVERLAY_STYLES = `
:host {
  all: initial;
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 2147483640;
  font-family: 'Inter', 'Noto Sans SC', -apple-system, BlinkMacSystemFont, sans-serif;
  font-size: 13px;
  line-height: 1.45;
  color: #f5f5f5;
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
  color: inherit;
  background: none;
  border: none;
  outline: none;
}

button {
  cursor: pointer;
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
  border-radius: 4px;
  transition: border-color 150ms ease, background 150ms ease;
}

.ars-pin-box.is-region {
  border: 1.5px dashed #878686;
  background: rgba(135, 134, 134, 0.08);
}

.ars-pin-box.is-element:not(.is-selected):not(.is-pulsing) {
  border: 1.5px solid transparent;
  background: transparent;
}

.ars-pin-box.is-element.is-selected,
.ars-pin-box.is-element.is-pulsing {
  border: 1.5px dashed #878686;
  background: rgba(135, 134, 134, 0.08);
}

.ars-pin-box.is-region.is-selected,
.ars-pin-box.is-region.is-pulsing {
  border-color: #f5f5f5;
  background: rgba(135, 134, 134, 0.14);
}

.ars-pin-box.is-pulsing {
  animation: ars-box-pulse 0.8s ease-in-out 3;
}

@keyframes ars-box-pulse {
  0%, 100% {
    box-shadow: 0 0 0 0 rgba(245, 245, 245, 0.45);
  }
  50% {
    box-shadow: 0 0 0 5px rgba(245, 245, 245, 0);
  }
}

.ars-pin-badge {
  position: absolute;
  top: -14px;
  right: -14px;
  width: 28px;
  height: 28px;
  min-width: 28px;
  padding: 0 4px;
  border-radius: 50%;
  background: #585757;
  border: 3px solid #272727;
  color: #ffffff;
  font-size: 12px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  pointer-events: auto;
  user-select: none;
  transition: transform 150ms ease, background 150ms ease, border-color 150ms ease, opacity 150ms ease;
}

.ars-pin-box.is-region .ars-pin-badge {
  right: auto;
  left: -14px;
}

.ars-pin-badge:hover {
  transform: scale(1.08);
}

.ars-pin-badge.is-status-resolved:not(.is-selected) {
  opacity: 0.78;
}

.ars-pin-badge.is-blocker::after {
  content: "";
  position: absolute;
  top: -3px;
  right: -3px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #b85c5c;
  border: 1.5px solid #111111;
}

.ars-pin-badge.is-selected {
  background: #000000;
  border-color: #f5f5f5;
  transform: scale(1.08);
}

.ars-pin-badge.is-pulsing {
  animation: ars-pin-pulse 0.75s ease-in-out 3;
}

@keyframes ars-pin-pulse {
  0%, 100% {
    transform: scale(1.08);
    box-shadow: 0 0 0 0 rgba(245, 245, 245, 0.55);
  }
  50% {
    transform: scale(1.22);
    box-shadow: 0 0 0 8px rgba(245, 245, 245, 0);
  }
}

/* Layer 2: Hover Outline & Draft Outline */
.ars-hover-box {
  position: fixed;
  border: 1.5px dashed #878686;
  background: rgba(135, 134, 134, 0.08);
  border-radius: 4px;
  pointer-events: none;
  z-index: 20;
  transition: left 50ms ease-out, top 50ms ease-out, width 50ms ease-out, height 50ms ease-out;
}

.ars-hover-label {
  position: absolute;
  left: 0;
  top: -23px;
  background: #111111;
  color: #f5f5f5;
  border: 1px solid #555555;
  font-size: 10px;
  font-weight: 500;
  padding: 2px 6px;
  border-radius: 3px;
  white-space: nowrap;
  max-width: 300px;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ars-hover-label.is-below {
  top: auto;
  bottom: -23px;
}

.ars-draft-outline {
  position: fixed;
  border: 1.5px solid #f5f5f5;
  background: rgba(135, 134, 134, 0.12);
  border-radius: 4px;
  pointer-events: none;
  z-index: 20;
}

.ars-draft-outline.is-region {
  border-style: dashed;
  border-color: #878686;
}

/* Layer 3: Region Capture Backdrop */
.ars-region-backdrop {
  position: fixed;
  inset: 0;
  z-index: 30;
  pointer-events: auto;
  cursor: crosshair;
  background: rgba(0, 0, 0, 0.16);
  user-select: none;
}

.ars-region-hint {
  position: fixed;
  top: 18px;
  left: 50%;
  transform: translateX(-50%);
  background: #111111;
  color: #f5f5f5;
  font-size: 12px;
  font-weight: 500;
  padding: 6px 12px;
  border-radius: 5px;
  border: 1px solid #555555;
  pointer-events: none;
  white-space: nowrap;
}

.ars-region-marquee {
  position: fixed;
  border: 1.5px dashed #878686;
  background: rgba(135, 134, 134, 0.12);
  border-radius: 4px;
  pointer-events: none;
}

.ars-region-size {
  position: absolute;
  right: 0;
  bottom: -23px;
  background: #000000;
  color: #ffffff;
  border: 1px solid #555555;
  font-size: 11px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 3px;
  white-space: nowrap;
}

/* Shared Popover / Card Surface */
.ars-card {
  position: fixed;
  bottom: 64px;
  right: 16px;
  width: min(356px, calc(100vw - 32px));
  max-height: calc(100vh - 88px);
  overflow-y: auto;
  background: #111111;
  border: 1px solid #555555;
  border-radius: 10px;
  padding: 13px;
  color: #f5f5f5;
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.55);
  pointer-events: auto;
  display: flex;
  flex-direction: column;
  gap: 9px;
  scrollbar-color: #333333 #111111;
  scrollbar-width: thin;
}

.ars-composer {
  z-index: 50;
}

.ars-detail-card {
  z-index: 40;
}

.ars-drawer {
  z-index: 40;
  width: min(370px, calc(100vw - 32px));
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

.ars-popover-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #f5f5f5;
  flex-shrink: 0;
}

.ars-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 10px;
  font-weight: 500;
  padding: 2px 6px;
  border-radius: 3px;
  background: #252525;
  border: 1px solid #333333;
  color: #f5f5f5;
  white-space: nowrap;
}

.ars-chip-seq {
  font-size: 12px;
  font-weight: 700;
  color: #ffffff;
  background: #585757;
  border-color: #585757;
  padding: 1px 7px;
  border-radius: 10px;
}

.ars-chip-status-open {
  background: #252525;
  border-color: #444444;
  color: #888888;
}

.ars-chip-status-in_progress {
  background: #252525;
  border-color: #555555;
  color: #f5f5f5;
}

.ars-chip-status-resolved {
  background: #101010;
  border-color: #16884c;
  color: #6cc794;
}

.ars-chip-status-dismissed {
  background: #101010;
  border-color: #333333;
  color: #777777;
}

.ars-chip-blocker {
  background: #252525;
  border-color: #b85c5c;
  color: #f3b2b2;
}

.ars-chip-normal {
  background: #252525;
  border-color: #555555;
  color: #f5f5f5;
}

.ars-chip-nit {
  background: #252525;
  border-color: #333333;
  color: #888888;
}

.ars-chip-zinc {
  background: #252525;
  border-color: #333333;
  color: #f5f5f5;
}

.ars-sublabel {
  font-size: 11px;
  color: #888888;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

.ars-icon-btn {
  width: 24px;
  height: 24px;
  border-radius: 3px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: #888888;
  flex-shrink: 0;
  transition: background 140ms ease, color 140ms ease;
}

.ars-icon-btn:hover {
  background: #252525;
  color: #f5f5f5;
}

/* Composer Controls */
.ars-section-label {
  font-size: 10px;
  font-weight: 500;
  color: #888888;
  margin-bottom: -4px;
  display: block;
}

.ars-pill-row {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.ars-pill-btn {
  padding: 3px 7px;
  font-size: 11px;
  font-weight: 500;
  border-radius: 3px;
  border: 1px solid #333333;
  background: #252525;
  color: #888888;
  transition: all 140ms ease;
}

.ars-pill-btn:hover {
  border-color: #555555;
  color: #f5f5f5;
}

.ars-pill-btn.is-active {
  background: #000000;
  border-color: #f5f5f5;
  color: #ffffff;
  font-weight: 600;
}

.ars-pill-btn.is-active-blocker {
  background: #000000;
  border-color: #b85c5c;
  color: #f3b2b2;
  font-weight: 600;
}

.ars-textarea {
  width: 100%;
  min-height: 68px;
  padding: 8px 10px;
  border-radius: 4px;
  border: 1px solid #555555;
  background: #252525;
  color: #f5f5f5;
  font-size: 12px;
  line-height: 1.5;
  resize: vertical;
  outline: none;
  transition: border-color 140ms ease;
}

.ars-textarea::placeholder {
  color: #777777;
}

.ars-textarea:focus {
  border-color: #f5f5f5;
}

.ars-dropzone {
  border: 1px dashed #555555;
  background: #252525;
  border-radius: 4px;
  padding: 7px 9px;
  display: flex;
  flex-direction: column;
  gap: 7px;
  transition: border-color 140ms ease, background 140ms ease;
}

.ars-dropzone.is-dragover {
  border-color: #f5f5f5;
  background: #101010;
}

.ars-dropzone-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.ars-dropzone-hint {
  font-size: 10.5px;
  color: #777777;
}

.ars-btn-outline {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 9px;
  border-radius: 3px;
  border: 1px solid #555555;
  background: #050505;
  color: #f5f5f5;
  font-size: 11px;
  font-weight: 500;
  transition: background 140ms ease, border-color 140ms ease;
  white-space: nowrap;
}

.ars-btn-outline:hover {
  background: #252525;
}

.ars-btn-primary {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 6px 12px;
  border-radius: 3px;
  background: #000000;
  border: 1px solid #f5f5f5;
  color: #ffffff;
  font-size: 12px;
  font-weight: 600;
  transition: background 140ms ease;
  white-space: nowrap;
}

.ars-btn-primary:hover {
  background: #252525;
}

.ars-btn-success {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 9px;
  border-radius: 3px;
  background: #050505;
  border: 1px solid #16884c;
  color: #6cc794;
  font-size: 11px;
  font-weight: 500;
  transition: background 140ms ease;
  white-space: nowrap;
}

.ars-btn-success:hover {
  background: #101010;
}

.ars-btn-danger-ghost {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  border-radius: 3px;
  background: #111111;
  border: 1px solid #333333;
  color: #888888;
  font-size: 11px;
  font-weight: 500;
  transition: all 140ms ease;
  white-space: nowrap;
}

.ars-btn-danger-ghost:hover {
  color: #f3b2b2;
  border-color: #b85c5c;
}

.ars-thumbs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.ars-thumb {
  position: relative;
  width: 56px;
  height: 44px;
  border-radius: 3px;
  overflow: hidden;
  border: 1px solid #333333;
  background: #101010;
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
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.85);
  border: 1px solid #444444;
  color: #ffffff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.ars-error {
  font-size: 11.5px;
  color: #f3b2b2;
  background: #252525;
  border: 1px solid #b85c5c;
  padding: 6px 9px;
  border-radius: 4px;
}

.ars-card-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 6px;
  border-top: 1px solid #222222;
}

.ars-kbd-hint {
  font-size: 11px;
  color: #777777;
}

.ars-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

/* Detail Card */
.ars-detail-content {
  font-size: 12px;
  line-height: 1.55;
  color: #f5f5f5;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 180px;
  overflow-y: auto;
  background: #101010;
  border: 1px solid #333333;
  border-radius: 8px;
  padding: 8px 10px;
}

.ars-agent-reply {
  font-size: 11.5px;
  line-height: 1.5;
  color: #f5f5f5;
  background: #252525;
  border-left: 2px solid #16884c;
  border-radius: 0 4px 4px 0;
  padding: 8px 10px;
  white-space: pre-wrap;
  word-break: break-word;
}

.ars-agent-reply-title {
  font-size: 10px;
  font-weight: 600;
  color: #6cc794;
  margin-bottom: 3px;
}

.ars-selector-box {
  font-size: 11px;
  color: #777777;
  background: #101010;
  border: 1px solid #222222;
  padding: 4px 8px;
  border-radius: 4px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ars-status-text {
  font-size: 11px;
  color: #888888;
}

.ars-status-text.is-resolved {
  color: #6cc794;
}

/* Standalone Drawer List */
.ars-drawer-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 360px;
  overflow-y: auto;
}

.ars-drawer-item {
  text-align: left;
  width: 100%;
  padding: 10px;
  border-radius: 8px;
  border: 1px solid #333333;
  background: #101010;
  display: flex;
  flex-direction: column;
  gap: 6px;
  transition: border-color 140ms ease, background 140ms ease;
}

.ars-drawer-item:hover {
  border-color: #555555;
  background: #252525;
}

.ars-drawer-item.is-selected {
  border-color: #f5f5f5;
  background: #252525;
}

.ars-drawer-item.is-resolved {
  opacity: 0.78;
}

.ars-drawer-text {
  font-size: 12px;
  line-height: 1.5;
  color: #f5f5f5;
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
  gap: 3px;
  padding: 3px 4px;
  border-radius: 5px;
  background: #111111;
  color: #f5f5f5;
  border: 1px solid #444444;
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.55);
}

.ars-toolbar.is-compact {
  padding: 3px;
  gap: 2px;
}

.ars-brand {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0 8px 0 6px;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: -0.01em;
  color: #f5f5f5;
}

.ars-brand-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #16884c;
  box-shadow: 0 0 0 2px rgba(22, 136, 76, 0.25);
}

.ars-tb-divider {
  width: 1px;
  height: 16px;
  background: #333333;
  margin: 0 2px;
}

.ars-tb-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 9px;
  border-radius: 3px;
  border: 1px solid transparent;
  font-size: 12px;
  font-weight: 500;
  color: #888888;
  transition: background 140ms ease, color 140ms ease, border-color 140ms ease;
  white-space: nowrap;
}

.ars-toolbar.is-compact .ars-tb-btn {
  height: 26px;
  padding: 0 8px;
}

.ars-tb-btn:hover {
  background: #252525;
  color: #f5f5f5;
}

.ars-tb-btn.is-active {
  background: #252525;
  border-color: #555555;
  color: #ffffff;
}

.ars-tb-kbd {
  font-size: 10px;
  padding: 1px 4px;
  border-radius: 2px;
  background: #111111;
  border: 1px solid #333333;
  color: #888888;
  font-weight: 500;
}

.ars-tb-btn.is-active .ars-tb-kbd {
  color: #f5f5f5;
  border-color: #555555;
}

.ars-tb-count {
  font-size: 10px;
  font-weight: 700;
  min-width: 17px;
  height: 17px;
  padding: 0 5px;
  border-radius: 10px;
  background: #585757;
  color: #ffffff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

/* Lightbox */
.ars-lightbox {
  position: fixed;
  inset: 0;
  z-index: 70;
  background: rgba(0, 0, 0, 0.84);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  pointer-events: auto;
}

.ars-lightbox img {
  max-width: 92vw;
  max-height: 88vh;
  border-radius: 8px;
  border: 1px solid #555555;
  background: #111111;
}

.ars-lightbox-close {
  position: fixed;
  top: 18px;
  right: 18px;
  width: 32px;
  height: 32px;
  border-radius: 3px;
  background: #050505;
  color: #f5f5f5;
  border: 1px solid #555555;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.ars-lightbox-close:hover {
  background: #252525;
}
`;

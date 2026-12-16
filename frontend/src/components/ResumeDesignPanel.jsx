import { useState } from "react";
import {
  ACCENT_SWATCHES,
  DESIGN_PRESETS,
  FONT_PAIR_OPTIONS,
  STANDARD_SECTIONS,
  contrastRatioOnWhite,
  getPresetById,
} from "./resumeDesignPresets";

const SECTION_LABEL_MAP = Object.fromEntries(STANDARD_SECTIONS.map((s) => [s.id, s.label]));

const GripIcon = () => (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
    <circle cx="5.5" cy="3.5" r="1.2" />
    <circle cx="10.5" cy="3.5" r="1.2" />
    <circle cx="5.5" cy="8" r="1.2" />
    <circle cx="10.5" cy="8" r="1.2" />
    <circle cx="5.5" cy="12.5" r="1.2" />
    <circle cx="10.5" cy="12.5" r="1.2" />
  </svg>
);

const ArrowUpIcon = () => (
  <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M8 12.5V3.5M4 7.5L8 3.5l4 4" />
  </svg>
);

const ArrowDownIcon = () => (
  <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M8 3.5v9M4 8.5l4 4 4-4" />
  </svg>
);

export default function ResumeDesignPanel({
  design,
  isCustomized,
  autosaveStatus,
  warnings,
  onSelectPreset,
  onUpdateDesign,
  onResetToPreset,
  onRevertDefault,
  onCloseMobile,
}) {
  const [dragIndex, setDragIndex] = useState(null);

  const contrastRatio = contrastRatioOnWhite(design.accent);
  const currentFont = FONT_PAIR_OPTIONS.find((f) => f.id === design.fontPair) || FONT_PAIR_OPTIONS[0];
  const minBodySize = design.atsMode ? 10 : 9;

  const handleToggleAtsMode = () => {
    const nextAtsMode = !design.atsMode;
    if (!nextAtsMode) {
      onUpdateDesign({ atsMode: false });
      return;
    }

    const patch = { atsMode: true };
    if (design.bodySize < 10) patch.bodySize = 10;
    if (!currentFont.isSystem) patch.fontPair = "humanist-sans";
    if (contrastRatioOnWhite(design.accent) < 4.5) patch.accent = "#111827";
    onUpdateDesign(patch);
  };

  const moveSection = (fromIdx, toIdx) => {
    if (toIdx < 0 || toIdx >= design.sectionOrder.length || fromIdx === toIdx) return;
    const nextOrder = [...design.sectionOrder];
    const [moved] = nextOrder.splice(fromIdx, 1);
    nextOrder.splice(toIdx, 0, moved);
    onUpdateDesign({ sectionOrder: nextOrder });
  };

  return (
    <aside
      className="resume-builder__design-sheet"
      aria-label="Resume Design Customizer"
    >
      {/* Mobile Bottom Sheet Handle */}
      <div className="resume-design__sheet-handle" aria-hidden="true">
        <span />
      </div>

      {/* Header Row */}
      <div className="resume-design__header">
        <div>
          <span className="resume-design__kicker">Typography &amp; Layout</span>
          <h2 className="resume-design__title">Design Studio</h2>
        </div>

        <div className="resume-design__header-actions">
          <span className="resume-design__autosave" role="status">
            {autosaveStatus === "saving"
              ? "Saving..."
              : autosaveStatus === "saved"
              ? "Saved"
              : isCustomized
              ? "Live preview"
              : "Template default"}
          </span>
          <button
            type="button"
            className="resume-design__text-btn"
            onClick={() => onResetToPreset(getPresetById(design.preset))}
          >
            Reset to preset
          </button>
          {isCustomized && (
            <button
              type="button"
              className="resume-design__text-btn"
              onClick={onRevertDefault}
            >
              Default
            </button>
          )}
          <button
            type="button"
            className="resume-design__close-mobile"
            onClick={onCloseMobile}
          >
            Done
          </button>
        </div>
      </div>

      {/* ATS-Safe Mode Lock */}
      <div className="resume-design__block resume-design__ats-box">
        <div className="resume-design__switch-row">
          <div>
            <label htmlFor="rb-ats-mode" className="resume-design__label-strong">
              ATS-safe mode
            </label>
            <p className="resume-design__subnote">
              {design.atsMode
                ? "Locked to >= 10pt body text, pure system font stacks, and >= 4.5:1 dark accents."
                : "Some applicant tracking systems read plain layouts and 10pt+ system typography better."}
            </p>
          </div>
          <button
            id="rb-ats-mode"
            type="button"
            role="switch"
            aria-checked={design.atsMode}
            className={`resume-design__toggle ${design.atsMode ? "is-on" : ""}`}
            onClick={handleToggleAtsMode}
          >
            <span className="resume-design__toggle-thumb" />
          </button>
        </div>

        {warnings.length > 0 && (
          <div className="resume-design__warnings" role="status" aria-live="polite">
            {warnings.map((w) => (
              <span key={w.id} className="resume-design__warning-chip">
                {w.text}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Curated Presets */}
      <div className="resume-design__block">
        <div className="resume-design__row-head">
          <span className="resume-design__kicker">Presets</span>
          <span className="resume-design__readout">
            {getPresetById(design.preset).name}
          </span>
        </div>
        <div className="resume-design__presets">
          {DESIGN_PRESETS.map((preset) => {
            const active = isCustomized && design.preset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                className={`resume-design__preset-card ${active ? "is-active" : ""}`}
                onClick={() => onSelectPreset(preset)}
              >
                <span
                  className="resume-design__preset-bar"
                  style={{ background: preset.settings.accent }}
                />
                <span className="resume-design__preset-name">{preset.name}</span>
                <span className="resume-design__preset-tag">{preset.tag}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Accent Color Swatches */}
      <div className="resume-design__block">
        <div className="resume-design__row-head">
          <span className="resume-design__kicker">Accent Colour</span>
          <span className="resume-design__readout">
            {design.accent.toUpperCase()} · {contrastRatio.toFixed(1)}:1
          </span>
        </div>
        <div className="resume-design__swatches">
          {ACCENT_SWATCHES.map((swatch) => {
            const isSelected = design.accent.toLowerCase() === swatch.hex.toLowerCase();
            return (
              <button
                key={swatch.hex}
                type="button"
                aria-label={`Accent ${swatch.name} (${swatch.hex})`}
                title={`${swatch.name} (${swatch.hex})`}
                className={`resume-design__swatch ${isSelected ? "is-selected" : ""}`}
                style={{ background: swatch.hex }}
                onClick={() => onUpdateDesign({ accent: swatch.hex })}
              />
            );
          })}
          {!design.atsMode && (
            <label htmlFor="rb-design-custom-color" className="resume-design__color-picker" title="Custom hex colour">
              <input
                id="rb-design-custom-color"
                name="customAccentColor"
                type="color"
                aria-label="Custom accent colour"
                value={design.accent}
                onChange={(e) => onUpdateDesign({ accent: e.target.value })}
              />
              <span>Custom</span>
            </label>
          )}
        </div>
      </div>

      {/* Typography Pair */}
      <div className="resume-design__block">
        <div className="resume-design__row-head">
          <label htmlFor="rb-font-pair" className="resume-design__kicker">
            Font Pairing
          </label>
          <span className="resume-design__readout">
            {currentFont.isSystem ? "System stack" : "Web font"}
          </span>
        </div>
        <select
          id="rb-font-pair"
          className="form-input resume-design__select"
          value={design.fontPair}
          onChange={(e) => onUpdateDesign({ fontPair: e.target.value })}
        >
          {FONT_PAIR_OPTIONS.map((pair) => {
            const disabled = design.atsMode && !pair.isSystem;
            return (
              <option key={pair.id} value={pair.id} disabled={disabled}>
                {pair.label}{!pair.isSystem ? " (Unlock ATS mode)" : ""}
              </option>
            );
          })}
        </select>
      </div>

      {/* Sliders with live tabular readouts */}
      <div className="resume-design__block resume-design__sliders">
        <div className="resume-design__slider-row">
          <div className="resume-design__row-head">
            <label htmlFor="rb-body-size" className="resume-design__kicker">Body Size</label>
            <span className="resume-design__readout">{design.bodySize} pt</span>
          </div>
          <input
            id="rb-body-size"
            type="range"
            min={minBodySize}
            max={11.5}
            step={0.5}
            value={design.bodySize}
            onChange={(e) => onUpdateDesign({ bodySize: Number(e.target.value) })}
          />
        </div>

        <div className="resume-design__slider-row">
          <div className="resume-design__row-head">
            <label htmlFor="rb-line-height" className="resume-design__kicker">Line Height</label>
            <span className="resume-design__readout">{design.lineHeight.toFixed(2)}</span>
          </div>
          <input
            id="rb-line-height"
            type="range"
            min={1.15}
            max={1.6}
            step={0.02}
            value={design.lineHeight}
            onChange={(e) => onUpdateDesign({ lineHeight: Number(e.target.value) })}
          />
        </div>

        <div className="resume-design__slider-row">
          <div className="resume-design__row-head">
            <label htmlFor="rb-page-margin" className="resume-design__kicker">Page Margin</label>
            <span className="resume-design__readout">{design.margin} mm</span>
          </div>
          <input
            id="rb-page-margin"
            type="range"
            min={12}
            max={24}
            step={1}
            value={design.margin}
            onChange={(e) => onUpdateDesign({ margin: Number(e.target.value) })}
          />
        </div>

        <div className="resume-design__slider-row">
          <div className="resume-design__row-head">
            <label htmlFor="rb-name-size" className="resume-design__kicker">Name Size</label>
            <span className="resume-design__readout">{design.nameSize} pt</span>
          </div>
          <input
            id="rb-name-size"
            type="range"
            min={22}
            max={34}
            step={1}
            value={design.nameSize}
            onChange={(e) => onUpdateDesign({ nameSize: Number(e.target.value) })}
          />
        </div>
      </div>

      {/* Segmented Style Controls */}
      <div className="resume-design__block resume-design__segments-grid">
        <div>
          <span className="resume-design__kicker">Density</span>
          <div className="resume-design__seg-group">
            {["compact", "normal", "airy"].map((d) => (
              <button
                key={d}
                type="button"
                className={`resume-design__seg-btn ${design.density === d ? "is-active" : ""}`}
                onClick={() => onUpdateDesign({ density: d })}
              >
                {d}
              </button>
            ))}
          </div>
        </div>

        <div>
          <span className="resume-design__kicker">Name Align</span>
          <div className="resume-design__seg-group">
            {["left", "center"].map((align) => (
              <button
                key={align}
                type="button"
                className={`resume-design__seg-btn ${design.nameAlign === align ? "is-active" : ""}`}
                onClick={() => onUpdateDesign({ nameAlign: align })}
              >
                {align}
              </button>
            ))}
          </div>
        </div>

        <div>
          <span className="resume-design__kicker">Heading Style</span>
          <div className="resume-design__seg-group">
            {["underline", "rule", "caps", "bar"].map((hs) => (
              <button
                key={hs}
                type="button"
                className={`resume-design__seg-btn ${design.headingStyle === hs ? "is-active" : ""}`}
                onClick={() => onUpdateDesign({ headingStyle: hs })}
              >
                {hs}
              </button>
            ))}
          </div>
        </div>

        <div>
          <span className="resume-design__kicker">Bullets</span>
          <div className="resume-design__seg-group">
            {[
              { id: "dot", label: "Dot" },
              { id: "dash", label: "Dash" },
              { id: "square", label: "Square" },
            ].map((b) => (
              <button
                key={b.id}
                type="button"
                className={`resume-design__seg-btn ${design.bulletStyle === b.id ? "is-active" : ""}`}
                onClick={() => onUpdateDesign({ bulletStyle: b.id })}
              >
                {b.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Section Order (Drag & Drop + Keyboard Accessible Up/Down) */}
      <div className="resume-design__block">
        <div className="resume-design__row-head">
          <span className="resume-design__kicker">Section Order</span>
          <span className="resume-design__readout">Drag or arrows</span>
        </div>
        <div className="resume-design__order-list">
          {design.sectionOrder.map((secId, idx) => {
            const label = SECTION_LABEL_MAP[secId] || secId;
            return (
              <div
                key={secId}
                draggable
                onDragStart={() => setDragIndex(idx)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragIndex !== null) moveSection(dragIndex, idx);
                  setDragIndex(null);
                }}
                onDragEnd={() => setDragIndex(null)}
                className={`resume-design__order-row ${dragIndex === idx ? "is-dragging" : ""}`}
              >
                <div className="resume-design__order-left">
                  <span className="resume-design__grip">
                    <GripIcon />
                  </span>
                  <span className="resume-design__order-label">{label}</span>
                </div>
                <div className="resume-design__order-btns">
                  <button
                    type="button"
                    className="resume-design__icon-btn"
                    disabled={idx === 0}
                    aria-label={`Move ${label} up`}
                    onClick={() => moveSection(idx, idx - 1)}
                  >
                    <ArrowUpIcon />
                  </button>
                  <button
                    type="button"
                    className="resume-design__icon-btn"
                    disabled={idx === design.sectionOrder.length - 1}
                    aria-label={`Move ${label} down`}
                    onClick={() => moveSection(idx, idx + 1)}
                  >
                    <ArrowDownIcon />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </aside>
  );
}

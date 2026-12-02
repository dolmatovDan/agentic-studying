/** Тема Mermaid из CSS-переменных Studio (как `mermaidTheme()` в прототипе). */
export function mermaidTheme(el: Element) {
  const css = getComputedStyle(el);
  const v = (name: string) => css.getPropertyValue(name).trim();
  return {
    theme: "base" as const,
    themeVariables: {
      fontFamily: "Inter, sans-serif",
      fontSize: "15px",
      darkMode: true,
      dropShadow: "none",
      background: v("--surface"),
      primaryColor: v("--surface-2"),
      primaryBorderColor: v("--line"),
      primaryTextColor: v("--text"),
      secondaryColor: v("--accent-soft"),
      tertiaryColor: v("--surface"),
      lineColor: v("--muted"),
      textColor: v("--text"),
      mainBkg: v("--surface-2"),
      nodeBorder: v("--line"),
      clusterBkg: v("--surface"),
      clusterBorder: v("--line"),
      edgeLabelBackground: v("--surface"),
      titleColor: v("--text"),
      // sequence-диаграммы
      actorBkg: v("--surface-2"),
      actorBorder: v("--line"),
      actorTextColor: v("--text"),
      actorLineColor: v("--muted"),
      signalColor: v("--muted"),
      signalTextColor: v("--text"),
      labelBoxBkgColor: v("--surface-2"),
      labelBoxBorderColor: v("--line"),
      labelTextColor: v("--text"),
      loopTextColor: v("--text"),
      noteBkgColor: v("--accent-soft"),
      noteBorderColor: v("--accent"),
      noteTextColor: v("--text"),
      activationBkgColor: v("--accent-soft"),
      activationBorderColor: v("--accent"),
    },
  };
}

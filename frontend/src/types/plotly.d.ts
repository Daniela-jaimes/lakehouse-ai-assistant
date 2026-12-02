declare module 'plotly.js-basic-dist-min' {
  const Plotly: {
    react: (
      root: HTMLElement,
      data: Record<string, unknown>[],
      layout?: Record<string, unknown>,
      config?: Record<string, unknown>,
    ) => Promise<HTMLElement>;
    Plots: {
      resize: (root: HTMLElement) => void;
    };
    purge: (root: HTMLElement) => void;
  };
  export default Plotly;
}

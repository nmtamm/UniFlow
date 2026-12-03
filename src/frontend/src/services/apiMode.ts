export function demoBackendEnabled(): boolean {
  const autoDivision = import.meta.env.VITE_AUTO_DIVISION;
  return (
    import.meta.env.MODE === 'prototype' ||
    autoDivision === 'false' ||
    (import.meta.env.DEV && autoDivision !== 'true')
  );
}

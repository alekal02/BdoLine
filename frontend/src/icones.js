const T = {
  reto: '<path d="M12 21V4M6 10l6-6 6 6"/>',
  esquerda: '<path d="M19 21v-7a5 5 0 0 0-5-5H4M9 4 4 9l5 5"/>',
  direita: '<path d="M5 21v-7a5 5 0 0 1 5-5h10M15 4l5 5-5 5"/>',
  retorno: '<path d="M18 21V10a6 6 0 0 0-12 0v8M2 14l4 4 4-4"/>',
  fim: '<path d="M5 21V4h13l-3 4 3 4H5"/>',
  garagem: '<path d="M3 21V10l9-6 9 6v11"/><path d="M7 21v-8h10v8M7 17h10"/>',
  seguir: '<path d="M5 21v-7a5 5 0 0 1 5-5h9"/><path d="m14 4 5 5-5 5"/>',
  caminhao: '<path d="M2 6h12v11H2zM14 10h4l4 4v3h-8"/><circle cx="6.5" cy="18" r="2"/><circle cx="17.5" cy="18" r="2"/>',
  balanca: '<path d="M4 21h16M12 21V8M6 8h12M12 4v4"/><path d="m6 8-3 7h6zM18 8l-3 7h6z"/>',
  destino: '<path d="M12 22V3M12 5h7l2 2.500-2 2.500h-7M12 12H5l-2 2.500L5 17h7"/>',
  voltar: '<path d="M19 21v-7a5 5 0 0 0-5-5H5"/><path d="m10 4-5 5 5 5"/>',
  camera: '<path d="M3 7h4l2-3h6l2 3h4v13H3z"/><circle cx="12" cy="13" r="4"/>',
  farol: '<path d="M11 5a7 7 0 0 0 0 14zM11 5h2v14h-2M16 8h5M16 12h5M16 16h5"/>',
  setas: '<path d="m7 7-5 5 5 5M17 7l5 5-5 5M7 12h.01M17 12h.01"/>',
  gota: '<path d="M12 3s7 7.500 7 12a7 7 0 0 1-14 0c0-4.500 7-12 7-12z"/>',
  oleo: '<path d="M3 11h9l3-3 6 2-2 9H5zM6 11V7h5v4"/>',
  pneu: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2"/>',
  lataria: '<path d="M3 6h18v11H3zM8 6v11M13 6v11M18 6v11"/>',
  lanterna: '<path d="M7 3h10v18H7zM7 9h10M7 15h10"/>',
  caixa: '<path d="M3 8h18l-2 10H5zM12 18v3"/>',
  extintor: '<path d="M8 9a4 4 0 0 1 8 0v12H8zM12 5V3M9 3h6M8 13h8"/>',
  triangulo: '<path d="M12 4 2.500 20h19zM12 10l-4 7h8z"/>',
  radio: '<path d="M3 8h18v12H3zM7 8l9-5M14 12h4M14 16h4"/><circle cx="8" cy="14" r="2.500"/>',
  velocimetro: '<path d="M4 19a9.500 9.500 0 1 1 16 0M12 14l4-5"/>',
  limpo: '<path d="m4 13 5 5L20 6"/>',
};

export function icone(nome) {
  return `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${T[nome] || ''}</svg>`;
}

export function fotoCaminhao(tipo, vista) {
  return new URL(`./fotos/${tipo === 'truck' ? 'truck' : 'toco'}-${vista}.webp`, import.meta.url).href;
}

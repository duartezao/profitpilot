/** Os ecrãs da Pesquisa PR, dentro da app ou no link público. A raiz abre no globo (next.config.ts). */
export function prRoutes(shareSlug?: string) {
  return shareSlug
    ? {
        facebook: `/partilha/${shareSlug}/facebook`,
        google: `/partilha/${shareSlug}/google`,
        list: `/partilha/${shareSlug}/lista`,
        markets: `/partilha/${shareSlug}/mercados`,
      }
    : {
        facebook: "/pesquisa/facebook",
        google: "/pesquisa/mapa",
        list: "/pesquisa/lista",
        markets: "/pesquisa/mercados",
      };
}

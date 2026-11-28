/*
 * Catálogo automático do buffet: escolhe a foto e o grupo pelo nome do item.
 * Tudo é servido localmente em /buffet — sem API externa, chave ou upload.
 */
(function () {
  "use strict";

  const GROUPS = [
    { id: "principais", label: "Pratos principais", icon: "🍖" },
    { id: "acompanhamentos", label: "Acompanhamentos", icon: "🥗" },
    { id: "sobremesas", label: "Sobremesas", icon: "🍰" },
    { id: "bebidas", label: "Bebidas", icon: "🥤" },
    { id: "outros", label: "Outros itens", icon: "🍽️" }
  ];

  const CATEGORIES = [
    {
      image: "/buffet/peru.jpg",
      group: "principais",
      words: ["peru", "chester", "peru de natal", "ave de natal"]
    },
    {
      image: "/buffet/linguica.jpg",
      group: "principais",
      words: ["linguica", "linguicas", "salsicha", "salsichas", "calabresa", "toscana", "paio", "hot dog", "cachorro quente"]
    },
    {
      image: "/buffet/carne.jpg",
      group: "principais",
      words: ["carne", "carnes", "carne bovina", "picanha", "churrasco", "bife", "costela", "maminha", "alcatra", "contrafile", "file", "cupim", "patinho", "acem", "bovino", "steak", "espetinho", "espeto", "pernil", "lombo", "suino", "leitao", "costelinha"]
    },
    {
      image: "/buffet/frango.jpg",
      group: "principais",
      words: ["frango", "frangos", "galinha", "coxa", "sobrecoxa", "asa", "frango a passarinho"]
    },
    {
      image: "/buffet/peixe.jpg",
      group: "principais",
      words: ["peixe", "peixes", "salmao", "tilapia", "atum", "bacalhau", "camarao", "frutos do mar", "seafood", "sushi"]
    },
    {
      image: "/buffet/massa.jpg",
      group: "principais",
      words: ["massa", "massas", "macarrao", "lasanha", "espaguete", "nhoque", "penne", "talharim", "carbonara", "bolonhesa"]
    },
    {
      image: "/buffet/frutas.jpg",
      group: "sobremesas",
      words: ["fruta", "frutas", "salada de fruta", "salada de frutas", "melancia", "abacaxi", "uva", "banana", "mamao", "laranja", "morango", "manga", "pera", "maca", "kiwi", "limao", "melao", "ameixa", "pessego"]
    },
    {
      image: "/buffet/mousse-maracuja.jpg",
      group: "sobremesas",
      words: ["mousse de maracuja", "mousse maracuja"]
    },
    {
      image: "/buffet/pudim.jpg",
      group: "sobremesas",
      words: ["pudim", "pudim de leite", "pudim de leite condensado"]
    },
    {
      image: "/buffet/panetone.jpg",
      group: "sobremesas",
      words: ["panetone", "panettone", "chocotone", "panetone recheado"]
    },
    {
      image: "/buffet/doces.jpg",
      group: "sobremesas",
      words: ["bolo", "bolos", "doce", "doces", "tortas", "sobremesas", "brigadeiros", "chocolates", "sorvetes", "sobremesa", "torta", "brigadeiro", "chocolate", "sorvete", "mousse", "pave", "pavetone", "cookie", "cupcake", "beijinho", "quindim", "gelado"]
    },
    {
      image: "/buffet/salpicao.jpg",
      group: "acompanhamentos",
      words: ["salpicao", "salpicao de frango"]
    },
    {
      image: "/buffet/maionese.jpg",
      group: "acompanhamentos",
      words: ["maionese", "salada de maionese", "batata maionese"]
    },
    {
      image: "/buffet/vinagrete.jpg",
      group: "acompanhamentos",
      words: ["vinagrete", "molho vinagrete"]
    },
    {
      image: "/buffet/salada.jpg",
      group: "acompanhamentos",
      words: ["salada", "saladas", "alface", "rucula", "tomate", "pepino", "verdura", "legume", "repolho", "cenoura", "beterraba", "brocolis", "couve"]
    },
    {
      image: "/buffet/farofa.jpg",
      group: "acompanhamentos",
      words: ["farofa", "farofa de bacon", "farofa de cebola", "farofa pronta"]
    },
    {
      image: "/buffet/arroz.jpg",
      group: "acompanhamentos",
      words: ["arroz", "feijao", "feijoada", "risoto", "tropeiro", "galinhada", "strogonoff", "escondidinho"]
    },
    {
      image: "/buffet/paes.jpg",
      group: "acompanhamentos",
      words: ["pao", "paes", "broa", "bisnaga", "rosca", "bolacha", "torrada", "croissant", "baguete", "baguette", "pao de queijo", "pao frances", "ciabatta"]
    },
    {
      image: "/buffet/frios.jpg",
      group: "acompanhamentos",
      words: ["queijo", "queijos", "presunto", "presuntos", "tender", "frios", "mortadela", "salame", "azeitona", "pate", "manteiga", "requeijao", "cream cheese", "ricota", "parmesao"]
    },
    {
      image: "/buffet/petiscos.jpg",
      group: "acompanhamentos",
      words: ["petisco", "petiscos", "salgadinho", "salgadinhos", "chips", "amendoim", "castanha", "pipoca", "bolinho", "coxinha", "pastel", "pizza", "batata frita", "batata", "mandioca", "nacho", "torresmo", "croquete", "empada"]
    },
    {
      image: "/buffet/cerveja.jpg",
      group: "bebidas",
      words: ["cerveja", "cervejas", "chopp", "chope", "brahma", "skol", "heineken", "budweiser", "corona", "antartica", "original", "spaten", "stella"]
    },
    {
      image: "/buffet/bebidas.jpg",
      group: "bebidas",
      words: ["refrigerante", "refrigerantes", "refri", "sucos", "aguas", "bebidas", "suco", "agua", "drink", "limonada", "coca", "guarana", "fanta", "sprite", "energetico", "vinho", "champanhe", "espumante", "caipirinha", "cha", "cafe", "bebida"]
    },
    {
      image: "/buffet/gelo.jpg",
      group: "outros",
      words: ["gelo", "ice", "gelo em cubos"]
    },
    {
      image: "/buffet/pratos-descartaveis.jpg",
      group: "outros",
      words: ["prato", "pratos", "prato descartavel", "pratos descartaveis", "prato de papel", "pratos de papel"]
    },
    {
      image: "/buffet/copos-descartaveis.jpg",
      group: "outros",
      words: ["copo", "copos", "copo descartavel", "copos descartaveis", "copo plastico", "copos plasticos"]
    },
    {
      image: "/buffet/talheres-descartaveis.jpg",
      group: "outros",
      words: ["talher", "talheres", "garfo", "garfos", "faca", "facas", "colher", "colheres", "talher descartavel", "talheres descartaveis"]
    },
    {
      image: "/buffet/carvao.jpg",
      group: "outros",
      words: ["carvao", "carvoes", "carvao vegetal", "briquete", "briquetes"]
    },
    {
      image: "/buffet/sal-grosso.jpg",
      group: "outros",
      words: ["sal", "sal grosso", "sal marinho", "sal de churrasco", "sal grosso para churrasco"]
    },
    {
      image: "/buffet/papel-toalha.jpg",
      group: "outros",
      words: ["papel toalha", "papel-toalha", "toalha de papel", "toalhas de papel"]
    },
    {
      image: "/buffet/sacos-de-lixo.jpg",
      group: "outros",
      words: ["saco de lixo", "sacos de lixo", "saco lixo", "sacos lixo", "saco plastico", "sacos plasticos"]
    },
    {
      image: "/buffet/descartaveis.jpg",
      group: "outros",
      words: ["guardanapo", "guardanapos", "descartavel", "descartaveis", "canudo", "canudos", "vela", "velas", "toalha", "toalhas", "bandeja", "bandejas", "recipiente", "recipientes", "marmita", "marmitas", "embalagem", "embalagens"]
    }
  ];

  const FALLBACK = "/buffet/buffet.jpg";

  function normalize(value) {
    return String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[-_]+/g, " ")
      .toLowerCase();
  }

  function matches(text, word) {
    return new RegExp(`(^|[^a-z0-9])${word}([^a-z0-9]|$)`).test(text);
  }

  function matchCategory(name) {
    const text = normalize(name).trim();
    if (!text) return null;
    return CATEGORIES.find((category) => category.words.some((word) => matches(text, word))) || null;
  }

  function suggest(name) {
    if (!normalize(name).trim()) return "";
    const category = matchCategory(name);
    return category ? category.image : FALLBACK;
  }

  function suggestCategory(name) {
    const category = matchCategory(name);
    return category ? category.group : "outros";
  }

  function groupFor(value) {
    const id = String(value || "").trim();
    return GROUPS.find((group) => group.id === id) || GROUPS[GROUPS.length - 1];
  }

  window.BuffetImages = {
    suggest,
    suggestCategory,
    groupFor,
    groups: GROUPS,
    fallback: FALLBACK,
    images: CATEGORIES.map((category) => category.image).concat(FALLBACK)
  };
})();

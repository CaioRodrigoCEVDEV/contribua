/*
 * Fotos automáticas do buffet: escolhe uma imagem pelo nome do item.
 * Tudo é servido localmente em /buffet — sem API externa, chave ou upload.
 */
(function () {
  "use strict";

  const CATEGORIES = [
    {
      image: "/buffet/peru.jpg",
      words: ["peru", "chester", "peru de natal", "ave de natal"]
    },
    {
      image: "/buffet/linguica.jpg",
      words: ["linguica", "linguicas", "salsicha", "salsichas", "calabresa", "toscana", "paio", "hot dog", "cachorro quente"]
    },
    {
      image: "/buffet/carne.jpg",
      words: ["carne", "carnes", "carne bovina", "picanha", "churrasco", "bife", "costela", "maminha", "alcatra", "contrafile", "file", "cupim", "patinho", "acem", "bovino", "steak", "espetinho", "espeto", "pernil", "lombo", "suino", "leitao", "costelinha"]
    },
    {
      image: "/buffet/frango.jpg",
      words: ["frango", "frangos", "galinha", "coxa", "sobrecoxa", "asa", "frango a passarinho"]
    },
    {
      image: "/buffet/peixe.jpg",
      words: ["peixe", "peixes", "salmao", "tilapia", "atum", "bacalhau", "camarao", "frutos do mar", "seafood", "sushi"]
    },
    {
      image: "/buffet/frutas.jpg",
      words: ["fruta", "frutas", "salada de fruta", "salada de frutas", "melancia", "abacaxi", "uva", "banana", "mamao", "laranja", "morango", "manga", "pera", "maca", "kiwi", "limao", "melao", "ameixa", "pessego"]
    },
    {
      image: "/buffet/salada.jpg",
      words: ["salada", "saladas", "salpicao", "maionese", "alface", "rucula", "tomate", "pepino", "verdura", "legume", "vinagrete", "repolho", "cenoura", "beterraba", "brocolis", "couve"]
    },
    {
      image: "/buffet/arroz.jpg",
      words: ["arroz", "feijao", "feijoada", "risoto", "farofa", "tropeiro", "galinhada", "strogonoff", "escondidinho"]
    },
    {
      image: "/buffet/massa.jpg",
      words: ["massa", "massas", "macarrao", "lasanha", "espaguete", "nhoque", "penne", "talharim", "carbonara", "bolonhesa"]
    },
    {
      image: "/buffet/paes.jpg",
      words: ["pao", "paes", "broa", "bisnaga", "rosca", "bolacha", "torrada", "croissant", "baguete", "baguette", "pao de queijo", "pao frances", "ciabatta"]
    },
    {
      image: "/buffet/doces.jpg",
      words: ["bolo", "bolos", "doce", "doces", "tortas", "sobremesas", "pudins", "brigadeiros", "chocolates", "sorvetes", "sobremesa", "torta", "pudim", "brigadeiro", "chocolate", "sorvete", "mousse", "pave", "cookie", "cupcake", "beijinho", "quindim", "gelado"]
    },
    {
      image: "/buffet/cerveja.jpg",
      words: ["cerveja", "cervejas", "chopp", "chope", "brahma", "skol", "heineken", "budweiser", "corona", "antartica", "original", "spaten", "stella"]
    },
    {
      image: "/buffet/bebidas.jpg",
      words: ["refrigerante", "refrigerantes", "refri", "sucos", "aguas", "bebidas", "suco", "agua", "drink", "limonada", "coca", "guarana", "fanta", "sprite", "energetico", "vinho", "champanhe", "espumante", "caipirinha", "cha", "cafe", "bebida"]
    },
    {
      image: "/buffet/gelo.jpg",
      words: ["gelo", "ice", "gelo em cubos"]
    },
    {
      image: "/buffet/frios.jpg",
      words: ["queijo", "queijos", "presunto", "presuntos", "tender", "frios", "mortadela", "salame", "azeitona", "pate", "manteiga", "requeijao", "cream cheese", "ricota", "parmesao"]
    },
    {
      image: "/buffet/descartaveis.jpg",
      words: ["prato", "pratos", "copo", "copos", "guardanapo", "guardanapos", "talher", "talheres", "descartavel", "descartaveis", "canudo", "canudos", "saco", "sacos", "papel", "vela", "velas", "toalha", "toalhas", "bandeja", "bandejas", "recipiente", "recipientes", "marmita", "marmitas", "embalagem", "embalagens", "carvao"]
    },
    {
      image: "/buffet/petiscos.jpg",
      words: ["petisco", "petiscos", "salgadinho", "salgadinhos", "chips", "amendoim", "castanha", "pipoca", "bolinho", "coxinha", "pastel", "pizza", "batata frita", "batata", "mandioca", "nacho", "torresmo", "croquete", "empada"]
    }
  ];

  const FALLBACK = "/buffet/buffet.jpg";

  function normalize(value) {
    return String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  }

  function matches(text, word) {
    return new RegExp(`(^|[^a-z0-9])${word}([^a-z0-9]|$)`).test(text);
  }

  function suggest(name) {
    const text = normalize(name).trim();
    if (!text) return "";
    for (const category of CATEGORIES) {
      if (category.words.some((word) => matches(text, word))) return category.image;
    }
    return FALLBACK;
  }

  window.BuffetImages = {
    suggest,
    fallback: FALLBACK,
    images: CATEGORIES.map((category) => category.image).concat(FALLBACK)
  };
})();

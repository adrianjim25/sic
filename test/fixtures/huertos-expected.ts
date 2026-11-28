// What the fixture body of law "huertos" holds, written out by hand from its
// text (fixtures/library/bodies/huertos/texto.txt). Both test places check
// against this list; it is never computed from the build.

export interface ExpectedProvision {
  number: string;
  title: string;
  structure: { level: string; number: string; name: string }[];
  text: string[];
}

const tituloI = { level: "Título", number: "I", name: "DISPOSICIONES GENERALES" };
const tituloII = { level: "Título", number: "II", name: "ADMINISTRACIÓN DE LOS HUERTOS" };

export const HUERTOS_SOURCE = "compilacion-2025";
export const HUERTOS_PROVISION_WORD = "Artículo";

export const HUERTOS_PROVISIONS: ExpectedProvision[] = [
  {
    number: "1",
    title: "Título breve.",
    structure: [tituloI, { level: "Capítulo", number: "1", name: "Nombre y propósito" }],
    text: ["Esta Ley se conocerá como la Ley de Huertos Comunitarios de Villa Inventada."],
  },
  {
    number: "2",
    title: "Propósito.",
    structure: [tituloI, { level: "Capítulo", number: "1", name: "Nombre y propósito" }],
    text: [
      "El propósito de esta Ley es fomentar el cultivo de alimentos en terrenos públicos en desuso.",
      "Se reconoce el derecho de los vecinos a organizarse para ese fin.",
    ],
  },
  {
    number: "3",
    title: "Definiciones.",
    structure: [tituloI, { level: "Capítulo", number: "2", name: "Definiciones" }],
    text: [
      "Para fines de esta Ley, “huerto” significa un terreno público que la Junta asigna a un grupo de vecinos para el cultivo.",
    ],
  },
  {
    number: "4",
    title: "Creación de la Junta.",
    structure: [tituloII, { level: "Capítulo", number: "1", name: "La Junta" }],
    text: [
      "Se crea la Junta de Huertos Comunitarios, compuesta por cinco miembros nombrados por el Alcalde.",
    ],
  },
  {
    number: "4-A",
    title: "Quórum.",
    structure: [tituloII, { level: "Capítulo", number: "1", name: "La Junta" }],
    text: [
      "Tres miembros constituirán quórum. Las decisiones se tomarán por mayoría de los presentes, salvo lo dispuesto en el Artículo 6 de esta Ley.",
    ],
  },
  {
    number: "5",
    title: "Solicitud de permiso.",
    structure: [tituloII, { level: "Capítulo", number: "2", name: "Permisos" }],
    text: [
      "Todo grupo de vecinos podrá solicitar a la Junta un permiso para cultivar un huerto & cuidarlo por un término de dos años.",
    ],
  },
  {
    number: "6",
    title: "Revocación.",
    structure: [tituloII, { level: "Capítulo", number: "2", name: "Permisos" }],
    text: [
      "La Junta podrá revocar un permiso por voto unánime de sus miembros cuando el huerto quede abandonado por más de seis meses.",
    ],
  },
];

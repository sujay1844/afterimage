export type Category = 'single' | 'dual' | 'extras'
/** Main, second, pale and dark. */
export type Shades = readonly [main: string, second: string, pale: string, dark: string]
export type Colour = { name: string; shades: Shades }
export type Review = { author: string; place: string; rating: number; text: string }
export type Product = {
  id: string
  name: string
  category: Category
  price: number
  sky: 'clear' | 'overcast' | 'dusk' | 'morning'
  /** Lowest and highest wind force it flies in. */
  wind?: readonly [from: number, to: number]
  summary: string
  description: string
  facts: string[]
  colours: Colour[]
  reviews: Review[]
}

export const CATEGORIES: Record<Category, string> = {
  single: 'One line',
  dual: 'Two lines',
  extras: 'Tails and line',
}

const INK = '#12263a'
const poppy: Colour = { name: 'Poppy', shades: ['#e5352b', '#ffc928', '#ffffff', INK] }
const harbour: Colour = { name: 'Harbour', shades: ['#2148c7', '#ff7a2f', '#eef4f5', INK] }
const samphire: Colour = { name: 'Samphire', shades: ['#0b7a57', '#f59ab5', '#f7f3c6', INK] }
const buoy: Colour = { name: 'Buoy', shades: ['#ff7a2f', '#12263a', '#ffffff', INK] }
const lemon: Colour = { name: 'Lemon', shades: ['#ffc928', '#2148c7', '#ffffff', INK] }
const thrift: Colour = { name: 'Thrift', shades: ['#ec5f8f', '#0b7a57', '#ffe9ef', INK] }

export const PRODUCTS: Product[] = [
  {
    id: 'fenland-diamond',
    name: 'Fenland Diamond',
    category: 'single',
    price: 34,
    sky: 'clear',
    wind: [2, 4],
    summary: 'The kite you drew as a child, with better spars.',
    description:
      'Four panels, two spars and a tail with seven bows. It climbs steadily, sits still, and forgives whoever is holding the line. Most people start here, and quite a few stay.',
    facts: ['80 by 95 cm', 'Ripstop nylon on birch spars', 'Comes with 30 m of line', 'Ages five and up'],
    colours: [poppy, harbour, samphire],
    reviews: [
      { author: 'Marit', place: 'Bergen', rating: 5, text: 'Up on the first try, with a six-year-old running the wrong way.' },
      { author: 'Tomasz', place: 'Gdynia', rating: 5, text: 'Lost a spar in a hedge. A new one came in the post two days later.' },
      { author: 'Aoife', place: 'Sligo', rating: 4, text: 'Lovely kite. Take the bows off the tail before you put it in a bag, or bring patience.' },
      { author: 'Jonas', place: 'Aarhus', rating: 5, text: 'Flew it for two hours while the soup got cold.' },
    ],
  },
  {
    id: 'heron-delta',
    name: 'Heron Delta',
    category: 'single',
    price: 58,
    sky: 'dusk',
    wind: [1, 4],
    summary: 'Two metres of wing for days with hardly any wind.',
    description:
      'The Heron goes up when flags hang limp. A deep keel keeps it pointed at the sky, and the wings flex in a gust instead of fighting it. Tie the line to a fence post and it will still be there after lunch.',
    facts: ['205 cm across', 'Ripstop polyester on carbon spars', 'Comes with 50 m of line', 'Rolls up to 100 cm'],
    colours: [harbour, poppy, thrift],
    reviews: [
      { author: 'Ilse', place: 'Ghent', rating: 5, text: 'There was no wind. It flew anyway.' },
      { author: 'Pedro', place: 'Aveiro', rating: 4, text: 'Beautiful in the evening. It is long when rolled, so measure your car.' },
      { author: 'Hanne', place: 'Husum', rating: 5, text: 'My father is 81 and has taken it over completely.' },
      { author: 'Colm', place: 'Galway', rating: 4, text: 'Steady as a table until about force four, then I brought it in.' },
    ],
  },
  {
    id: 'lantern-box',
    name: 'Lantern Box',
    category: 'single',
    price: 72,
    sky: 'morning',
    wind: [4, 6],
    summary: 'Two square cells that like a proper blow.',
    description:
      'Box kites need wind, and then they do not move at all. The Lantern stands in the sky as if on a shelf. The cross spars are tensioned by hand, so it packs down to a bundle the size of an umbrella.',
    facts: ['60 by 60 by 90 cm', 'Cotton lawn on spruce spars', 'Comes with 60 m of line', 'Four spare ferrules included'],
    colours: [samphire, harbour, poppy],
    reviews: [
      { author: 'Greta', place: 'Rostock', rating: 5, text: 'Putting it together takes ten minutes and is half the fun.' },
      { author: 'Luc', place: 'Brest', rating: 5, text: 'Force five, not a wobble. People came over to ask.' },
      { author: 'Sanne', place: 'Texel', rating: 3, text: 'Good kite, but it really does need wind. Believe the table.' },
      { author: 'Matteo', place: 'Trieste', rating: 5, text: 'It hangs in our hallway when it is not flying.' },
    ],
  },
  {
    id: 'pocket-sled',
    name: 'Pocket Sled',
    category: 'single',
    price: 19,
    sky: 'overcast',
    wind: [2, 5],
    summary: 'No spars, nothing to break. Lives in a coat.',
    description:
      'The wind itself holds the Sled open, so there is nothing to put together and nothing to snap. Stuff it into its pouch, forget about it, and find it again on the next good beach.',
    facts: ['55 by 65 cm', 'Ripstop nylon, no spars', 'Comes with 20 m of line', 'Weighs 60 g with its pouch'],
    colours: [lemon, thrift, buoy],
    reviews: [
      { author: 'Niamh', place: 'Cork', rating: 5, text: 'It has been in my coat since March. Flown on eleven beaches.' },
      { author: 'Olek', place: 'Sopot', rating: 4, text: 'It folds up when the wind drops, and opens again by itself.' },
      { author: 'Britt', place: 'Ystad', rating: 5, text: 'Bought one, then three more for the cousins.' },
      { author: 'Hugo', place: 'Biarritz', rating: 4, text: 'The line is a bit short for me. The kite is great.' },
    ],
  },
  {
    id: 'sparrow-stunt',
    name: 'Sparrow Stunt',
    category: 'dual',
    price: 84,
    sky: 'morning',
    wind: [3, 6],
    summary: 'Pull left, go left. A first kite for tricks.',
    description:
      'A small two-line kite that answers quickly and shrugs off a nosedive. The leading edge is sewn double where it tends to hit the sand. Expect a loop within ten minutes and a sore neck by evening.',
    facts: ['145 cm across', 'Ripstop polyester on fibreglass spars', 'Two 25 m lines and wrist straps', 'Ages ten and up'],
    colours: [thrift, poppy, harbour],
    reviews: [
      { author: 'Femke', place: 'Zandvoort', rating: 5, text: 'Crashed it about forty times on the first day. Not a mark on it.' },
      { author: 'Rui', place: 'Peniche', rating: 5, text: 'Fast, but it tells you what it is going to do.' },
      { author: 'Kasia', place: 'Hel', rating: 4, text: 'Untangling the lines is a skill of its own.' },
      { author: 'Declan', place: 'Bundoran', rating: 5, text: 'My daughter does figure eights. I hold the bag.' },
    ],
  },
  {
    id: 'razorbill-foil',
    name: 'Razorbill Foil',
    category: 'dual',
    price: 96,
    sky: 'clear',
    wind: [3, 6],
    summary: 'A soft wing that pulls like a large dog.',
    description:
      'Nine cells fill with air and become a wing. The Razorbill has no hard parts, so it lands softly, but it does pull: put your heels in, and keep it away from small children in a force six.',
    facts: ['180 cm across', 'Ripstop nylon, no spars', 'Two 25 m lines and wrist straps', 'Ages fourteen and up'],
    colours: [buoy, samphire, lemon],
    reviews: [
      { author: 'Signe', place: 'Thy', rating: 5, text: 'It moved me two metres along the beach. I am not a small person.' },
      { author: 'Bram', place: 'Ostend', rating: 4, text: 'Shake the sand out of the cells or it gets heavy.' },
      { author: 'Elena', place: 'Santander', rating: 5, text: 'Folds up smaller than my towel.' },
      { author: 'Finn', place: 'Sylt', rating: 5, text: 'Better exercise than the thing I was paying for monthly.' },
    ],
  },
  {
    id: 'ribbon-tail',
    name: 'Ribbon Tail',
    category: 'extras',
    price: 14,
    sky: 'dusk',
    summary: 'Nine metres of ribbon to steady a nervous kite.',
    description:
      'A tail adds drag at the bottom, which is what a twitchy kite needs. This one clips onto anything we make, and onto most things we do not. It also looks very good on a bicycle.',
    facts: ['9 m long, 6 cm wide', 'Ripstop offcuts from the workshop', 'Clips on with a brass swivel', 'Weighs 40 g'],
    colours: [poppy, samphire, lemon],
    reviews: [
      { author: 'Yara', place: 'Porto', rating: 5, text: 'Calmed the Diamond down in a gusty bay.' },
      { author: 'Emil', place: 'Skagen', rating: 5, text: 'Yes, it is on the bicycle.' },
      { author: 'Roos', place: 'Domburg', rating: 4, text: 'Wind it around your hand, never into a ball. Trust me.' },
      { author: 'Kieran', place: 'Tramore', rating: 5, text: 'Made from offcuts, so no two are quite the same.' },
    ],
  },
  {
    id: 'hoop-winder',
    name: 'Hoop Winder',
    category: 'extras',
    price: 22,
    sky: 'overcast',
    summary: 'A beech hoop with sixty metres of line on it.',
    description:
      'Winding in by hand is where fingers get cut. The Hoop is wide enough to hold in two hands and turns the line in at half a metre a go. The end is spliced, so there is no knot to come undone.',
    facts: ['22 cm across', 'Oiled beech, painted rim', '60 m of braided line, holds 40 kg', 'Fits every single-line kite here'],
    colours: [harbour, buoy, thrift],
    reviews: [
      { author: 'Astrid', place: 'Odense', rating: 5, text: 'Why did I ever wind line around a stick.' },
      { author: 'Paulo', place: 'Nazaré', rating: 5, text: 'Feels good in the hands, also in January.' },
      { author: 'Wim', place: 'Katwijk', rating: 4, text: 'The paint wears a little on the rim. I like it more now.' },
      { author: 'Orla', place: 'Dingle', rating: 5, text: 'Sixty metres is higher than you think.' },
    ],
  },
]

export function findProduct(id: string | null): Product | undefined {
  return PRODUCTS.find((product) => product.id === id)
}

export function findColour(productId: string, name: string): Colour | undefined {
  return findProduct(productId)?.colours.find((colour) => colour.name === name)
}

export type Category = 'powder' | 'gear'
/** Main, second, pale and dark. */
export type Shades = readonly [main: string, second: string, pale: string, dark: string]
export type Option = { name: string; shades: Shades }
export type Review = { author: string; place: string; rating: number; text: string }
export type Product = {
  id: string
  name: string
  category: Category
  price: number
  wall: 'pink' | 'grey' | 'green' | 'yellow'
  /** First and last part of the day it suits. */
  hours?: readonly [from: number, to: number]
  summary: string
  description: string
  facts: string[]
  /** What there is to choose, such as the blend. */
  choice: string
  options: Option[]
  reviews: Review[]
}

export const CATEGORIES: Record<Category, string> = {
  powder: 'Coffee powder',
  gear: 'Filters and tumblers',
}

const INK = '#2b1712'
const steel: Option = { name: 'Steel', shades: ['#c3ced1', '#93a5ab', '#f4f8f8', INK] }
const brass: Option = { name: 'Brass', shades: ['#e2a82b', '#b67a14', '#fbe39c', INK] }
const copper: Option = { name: 'Copper', shades: ['#cf7747', '#9c4d27', '#f6c3a2', INK] }

/** The same packet with a stripe that tells how much chicory is in it. */
function blends(main: string, names: string[]): Option[] {
  const stripes: Record<string, string> = { 'No chicory': '#0b7a4b', '80:20': '#ffc421', '70:30': '#ee6c95' }
  return names.map((name) => ({ name, shades: [main, stripes[name]!, '#fff6e6', INK] }))
}

export const PRODUCTS: Product[] = [
  {
    id: 'house-blend',
    name: 'House Blend',
    category: 'powder',
    price: 340,
    wall: 'pink',
    hours: [1, 3],
    summary: 'The one your filter already knows.',
    description:
      'Plantation A and peaberry, roasted dark enough to stand up to milk. Ground for a filter, never for a machine. The first decoction is thick, and the second is still worth drinking.',
    facts: ['250 g, about 30 tumblers', 'Roasted this week', 'Ground for South Indian filters', 'Keeps for a month in a tin'],
    choice: 'Coffee to chicory',
    options: blends('#c8322b', ['80:20', '70:30', 'No chicory']),
    reviews: [
      { author: 'Lakshmi', place: 'Jayanagar', rating: 5, text: 'My mother asked which shop it was from. She has never asked before.' },
      { author: 'Imran', place: 'Frazer Town', rating: 5, text: 'Ordered at noon, drinking it the next day by lunch.' },
      { author: 'Pooja', place: 'HSR Layout', rating: 4, text: 'Go for 70:30 if you like it thick. 80:20 if you like to taste the coffee.' },
      { author: 'Vikram', place: 'Mysuru', rating: 5, text: 'Better than what I carry back from home, and I am from Hassan.' },
    ],
  },
  {
    id: 'estate-peaberry',
    name: 'Estate Peaberry',
    category: 'powder',
    price: 480,
    wall: 'grey',
    hours: [2, 4],
    summary: 'Small round beans from one hill in Chikkamagaluru.',
    description:
      'One bean in a hundred grows alone in its cherry and comes out round. These are from a single estate under Mullayanagiri. Light, a bit like jaggery, and good without milk if you are that person.',
    facts: ['250 g, about 28 tumblers', 'Grown at 1,200 metres', 'Shade grown, washed', 'Medium roast'],
    choice: 'Coffee to chicory',
    options: blends('#ffc421', ['No chicory', '80:20']),
    reviews: [
      { author: 'Arjun', place: 'Indiranagar', rating: 5, text: 'Finally stopped paying three hundred rupees for a pour-over.' },
      { author: 'Shreya', place: 'Koramangala', rating: 4, text: 'Lovely black. With milk it gets a little lost.' },
      { author: 'Thomas', place: 'Kochi', rating: 5, text: 'Smells like the drive up the ghat.' },
      { author: 'Nandini', place: 'Basavanagudi', rating: 5, text: 'I keep it for Sundays.' },
    ],
  },
  {
    id: 'coorg-robusta',
    name: 'Coorg Robusta',
    category: 'powder',
    price: 290,
    wall: 'yellow',
    hours: [5, 7],
    summary: 'Twice the caffeine. For release nights.',
    description:
      'Robusta gets looked down on by people who sleep eight hours. This one is dark, strong and holds its froth when you pour it from a height. Please do not have it after ten unless something is down.',
    facts: ['250 g, about 32 tumblers', 'From pepper estates near Madikeri', 'Dark roast', 'Makes the best froth'],
    choice: 'Coffee to chicory',
    options: blends('#0b6b47', ['80:20', '70:30', 'No chicory']),
    reviews: [
      { author: 'Rahul', place: 'Whitefield', rating: 5, text: 'Migration finished at 4 am. So did the packet.' },
      { author: 'Deepa', place: 'Madikeri', rating: 5, text: 'Tastes like home and works like an alarm.' },
      { author: 'Sneha', place: 'Bellandur', rating: 4, text: 'One tumbler is enough. Two is a decision.' },
      { author: 'Joseph', place: 'Cooke Town', rating: 5, text: 'The froth sits there till the last sip.' },
    ],
  },
  {
    id: 'monsoon-malabar',
    name: 'Monsoon Malabar',
    category: 'powder',
    price: 420,
    wall: 'pink',
    hours: [4, 6],
    summary: 'Left out in the rain on purpose.',
    description:
      'The beans sit in open warehouses in Mangaluru from June to September and swell in the wet wind. What comes out is mellow, earthy and hardly sour at all. Made for four in the afternoon, when it is pouring anyway.',
    facts: ['250 g, about 28 tumblers', 'Monsooned for twelve weeks', 'Low acid, easy on the stomach', 'Medium dark roast'],
    choice: 'Coffee to chicory',
    options: blends('#2d5f8b', ['No chicory', '80:20', '70:30']),
    reviews: [
      { author: 'Kavya', place: 'Mangaluru', rating: 5, text: 'With rain outside and a plate of bajji. That is the review.' },
      { author: 'Suresh', place: 'Rajajinagar', rating: 4, text: 'Very smooth. I add a little of the Robusta.' },
      { author: 'Ayesha', place: 'Richmond Town', rating: 5, text: 'My stomach has forgiven me for coffee.' },
      { author: 'Girish', place: 'Udupi', rating: 5, text: 'They got the monsoon right.' },
    ],
  },
  {
    id: 'cold-brew-bags',
    name: 'Cold Brew Bags',
    category: 'powder',
    price: 380,
    wall: 'yellow',
    hours: [3, 5],
    summary: 'Fridge at night, coffee by stand-up.',
    description:
      'Drop a bag in a bottle of water before you sleep and take it out in the morning. No filter, no waiting, nothing to wash. For April, when even the fan is tired.',
    facts: ['Five bags, one litre each', 'Coarse ground', 'Steep for twelve hours', 'The bags go in the compost'],
    choice: 'Roast',
    options: [
      { name: 'Medium', shades: ['#7a4426', '#ffc421', '#fdf3ea', INK] },
      { name: 'Dark', shades: ['#3e1f14', '#ee6c95', '#fdf3ea', INK] },
    ],
    reviews: [
      { author: 'Nikhil', place: 'Electronic City', rating: 5, text: 'The office fridge has my name on four bottles.' },
      { author: 'Tanvi', place: 'Sadashivanagar', rating: 4, text: 'Twelve hours means twelve. I tried six.' },
      { author: 'Harish', place: 'Chennai', rating: 5, text: 'Bengaluru does not know what April is. This helped.' },
      { author: 'Meghana', place: 'Yelahanka', rating: 4, text: 'Good with tonic water, do not tell my grandfather.' },
    ],
  },
  {
    id: 'two-cup-filter',
    name: 'Two-Cup Filter',
    category: 'gear',
    price: 850,
    wall: 'green',
    summary: 'Two chambers, one plunger, no electricity.',
    description:
      'Powder on top, hot water over it, and then you leave it alone. The holes are punched small enough to be slow, which is the whole point. Works in a power cut, and will outlive your espresso machine.',
    facts: ['200 ml of decoction', '16 cm tall', 'Lid, plunger and two chambers', 'Spare plates always in stock'],
    choice: 'Metal',
    options: [brass, steel, copper],
    reviews: [
      { author: 'Raghav', place: 'Malleshwaram', rating: 5, text: 'Set it at night, wake up to decoction. Peak automation.' },
      { author: 'Farah', place: 'Shivajinagar', rating: 5, text: 'Slow drip, no powder at the bottom.' },
      { author: 'Anitha', place: 'Coimbatore', rating: 4, text: 'The brass needs tamarind once a month. It is worth it.' },
      { author: 'Rohit', place: 'Pune', rating: 5, text: 'Replaced a machine that cost forty times as much.' },
    ],
  },
  {
    id: 'davara-set',
    name: 'Davara Set',
    category: 'gear',
    price: 320,
    wall: 'pink',
    summary: 'A tumbler, a bowl, and something to do with your hands.',
    description:
      'Pour it from the tumbler to the davara and back until it is cool enough and has a proper head of froth. Start low. A metre is for people who have already ruined a shirt.',
    facts: ['Holds 150 ml', 'Rolled rim, will not cut', 'Safe in the dishwasher', 'Stacks'],
    choice: 'Metal',
    options: [steel, brass, copper],
    reviews: [
      { author: 'Sanjana', place: 'JP Nagar', rating: 5, text: 'Bought one. Then three more, because people come home.' },
      { author: 'Kiran', place: 'Hubballi', rating: 5, text: 'Right weight, right rim. Someone here drinks coffee.' },
      { author: 'Varun', place: 'Marathahalli', rating: 4, text: 'It gets hot. It is supposed to. Hold it by the rim.' },
      { author: 'Zoya', place: 'Hyderabad', rating: 5, text: 'I use it for chai. Sorry.' },
    ],
  },
  {
    id: 'powder-tin',
    name: 'Powder Tin',
    category: 'gear',
    price: 260,
    wall: 'grey',
    summary: 'Shuts tight. Survives the monsoon.',
    description:
      'Coffee powder and July do not get along. This tin has a second lid inside, so the damp stays out and the smell stays in. It takes one whole packet, without a rubber band.',
    facts: ['Holds 250 g', 'Two lids', 'Painted by hand in Channapatna', 'Do not store dal in it'],
    choice: 'Colour',
    options: [
      { name: 'Auto yellow', shades: ['#ffc421', '#0b6b47', '#fff6e6', INK] },
      { name: 'Tabebuia', shades: ['#ee6c95', '#2b1712', '#fff0f4', INK] },
      { name: 'Metro purple', shades: ['#6b3f98', '#ffc421', '#f5eefb', INK] },
    ],
    reviews: [
      { author: 'Bhavana', place: 'Vijayanagar', rating: 5, text: 'Opened it after two weeks. Still smells like the first day.' },
      { author: 'Abhishek', place: 'Kolkata', rating: 4, text: 'The inner lid is tight. Use a spoon.' },
      { author: 'Rekha', place: 'Banashankari', rating: 5, text: 'There is dal in it now. It is also good for dal.' },
      { author: 'Joel', place: 'Whitefield', rating: 5, text: 'The purple one matches my commute.' },
    ],
  },
]

export function findProduct(id: string | null): Product | undefined {
  return PRODUCTS.find((product) => product.id === id)
}

export function findOption(productId: string, name: string): Option | undefined {
  return findProduct(productId)?.options.find((option) => option.name === name)
}

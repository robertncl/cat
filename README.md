# Cat Simulator

A browser-based 3D cat built with [Three.js](https://threejs.org/). The cat lives its own life in a small room: it gets hungry, sleepy, playful and lonely, and eats, naps, grooms, climbs, hunts and seeks you out accordingly. Your pointer is a laser dot for it to stalk. Choose from [13 breeds](#breeds), each with its own build, coat, way of moving, voice and temperament.

Everything is generated in code, so the project has no model, texture or audio files:

- **Body:** one seamless skinned mesh, built from soft-blended shapes to the breed's proportions and moved by a skeleton.
- **Fur:** shell-rendered strands that lie along the body, from a Siamese's sleek coat to a Persian's, with tabby stripes, rosettes, points, patches and other markings painted per coat.
- **Movement:** every step, glance, change of posture and leap sets out from however the body is moving at that moment, and starts and stops gently, at any frame rate. Feet stay planted with inverse kinematics and roll from heel to toe. A walk (hind paws stepping into the prints of the fore paws) loosens into a trot and then a gallop as the cat speeds up. The shoulder blades slide, the eyes lead the head, and the tail is a damped whip that drapes over whatever is below it.
- **Behaviour:** needs such as hunger, energy and playfulness rise and fall, some faster than others depending on the breed. When the cat has nothing better to do, it picks what suits them best.
- **Sound:** meows and purrs are synthesised with the Web Audio API, in a voice to suit the breed.

There is no build step and nothing to install. The app is plain HTML, CSS and ES modules, and Three.js is loaded from a CDN through an import map.

## Getting started

### Requirements

- A modern browser with WebGL 2 and ES module support (current Chrome, Firefox, Safari or Edge)
- Any static file server (examples below)
- An internet connection the first time you load the page, to fetch Three.js from `cdn.jsdelivr.net`

### Run it locally

Browsers block ES modules on `file://` URLs, so opening `index.html` directly won't work. Serve the folder over HTTP instead. Pick whichever of these you have installed:

```bash
# Python 3
python3 -m http.server 8000

# Node.js
npx serve .            # or: npx http-server -p 8000

# PHP
php -S localhost:8000
```

Then open <http://localhost:8000> in your browser. (`npx serve` uses port 3000 by default, so open <http://localhost:3000> if you used it.)

The VS Code **Live Server** extension also works: right-click `index.html` and choose **Open with Live Server**. The page's Content Security Policy blocks the script Live Server injects, so refresh the page yourself after a change.

## How to play

| Input | What it does |
| --- | --- |
| Move the pointer | Moves the laser dot. A playful cat stalks, chases and pounces on it; a tired one just watches (turn it off with **Laser dot**) |
| Click the floor | Calls the cat to that spot |
| Click the cat tree | Sends the cat up to that platform |
| Click the cat, or hold and stroke | Pets it. It purrs, but every cat has its limit |
| Right-drag, scroll | Turns the camera, zooms |
| **Fill bowl** | Feeds the cat. The bowl empties as it eats, and a hungry cat will ask |
| **Throw ball**, **Startle** | Just that |
| `Space` | Gets the cat up |
| **Breed** list (top right) | Swaps the cat for one of another breed |
| The button under it, or `H` | Asks for what that breed is known for |
| **Coat** swatches | Changes the colour. Your cat is saved in the browser |
| **Sound** button | Mutes or unmutes the cat |

### Keyboard shortcuts

| Key | Action | Key | Action |
| --- | --- | --- | --- |
| `S` | Sit | `T` | Stretch |
| `L` | Lie down | `R` | Roll over |
| `F` | Loaf | `J` | Jump |
| `Z` | Sleep | `P` | Pounce |
| `G` | Groom | `M` | Meow |
| `C` | Climb the cat tree | `U` | Purr |
| `X` | Scratch the post | `Q` | Zoomies |
| `H` | What the breed is known for | `Space` | Get up |

While the breed list has the focus, letter keys search the list instead. Sit, Lie down, Loaf and Sleep hold until you give another command. The other actions play once, then the cat goes back to doing as it pleases. The bars at the top left show how it feels.

Browsers only allow audio after you interact with the page, so the cat stays silent until your first click or key press.

## Breeds

| Breed | What sets it apart | Known for |
| --- | --- | --- |
| Domestic Shorthair | The ordinary house cat, which the others are measured against | Coming to say hello |
| Abyssinian | Lithe, long-legged and big-eared, with bands of colour on every hair | Leaping to the top of the cat tree |
| Bengal | Long and muscular, with rosettes on a short, glossy coat | Dabbling in the water |
| British Shorthair | Round and dense, with short legs and a plush coat that stands off the body | Loafing |
| Maine Coon | The largest: long and shaggy, with a ruff, breeches and tufted ears | Chirruping |
| Manx | No tail, a round rump, and hind legs longer than the front | Running like a rabbit |
| Munchkin | An ordinary body on very short legs | Sitting up for a better view |
| Persian | Low and broad, with a flat face and the longest coat | Finding a cushion |
| Ragdoll | Big and soft, with dark points and blue eyes | Flopping over |
| Russian Blue | Fine-boned, with silver-tipped blue fur and green eyes | Keeping its distance |
| Scottish Fold | Round all over, with ears folded flat | Sitting like a Buddha |
| Siamese | Long and slender, with a wedge of a head, huge ears and dark points | Holding a conversation |
| Sphynx | No fur to speak of, and plenty of wrinkles | Finding a warm bed |

The build also decides how a cat moves. All breeds walk, trot and gallop at speeds that suit the length of their legs, so a Munchkin scurries to keep up where a Maine Coon strolls.

Builds follow the [breed standards](https://cfa.org/breeds/) of the Cat Fanciers' Association, and sizes follow the weights measured by [Kienzle and Moik (2011)](https://www.cambridge.org/core/services/aop-cambridge-core/content/view/S0007114511001802). Temperaments follow a survey of 5,726 cats by [Salonen et al. (2019)](https://pubmed.ncbi.nlm.nih.gov/31138836/) for the breeds it covers. Voices and the finer points of gait go by how each breed is usually described, as there are few measurements of either.

To add a breed, add an entry to `src/breeds.js`. It only needs to say how the breed differs from an ordinary cat.

## Project structure

```
index.html       Page layout, UI panels and the Three.js import map
style.css        UI styling
src/boot.js      Loads main.js and shows a message if the app cannot start
src/main.js      Scene, camera, lighting, UI wiring and input handling
src/breeds.js    The breeds: build, coats, gait, voice and temperament of each
src/anatomy.js   A cat's frame and outline, worked out from its breed's proportions
src/cat.js       Builds the cat: skeleton, mesh, skin weights and face
src/sdf.js       Turns the body's blended shapes into a mesh (signed distance field + surface nets)
src/coat.js      Paints colours and markings, and decides how long the hair is where
src/fur.js       Fur, skin and eye shaders
src/behavior.js  The cat's mind: needs, attention, and every behaviour as an interruptible script
src/motion.js    The cat's body: getting about, postures, leaps, gaze and breathing
src/gait.js      The order in which the legs take their turns, and how the trunk rides on them
src/legs.js      Foot placement and leg IK
src/tail.js      The tail
src/poses.js     Postures
src/springs.js   The arithmetic of smooth movement
src/room.js      Furniture, bowls and ball, and what can be stood on or must be walked around
src/audio.js     Synthesised meow and purr sounds
```

## Deploying

The project is a static site, so any static host works (GitHub Pages, Netlify, Vercel, Cloudflare Pages and so on). Publish the repository root as-is. No build command is needed.

`index.html` sets a Content Security Policy and pins each Three.js file to a hash. A policy in the page cannot stop other sites from framing it, so if your host lets you set headers, also send `Content-Security-Policy: frame-ancestors 'none'`.

### Updating Three.js

Change the version everywhere it appears in `index.html`, then replace the `sha384-` hash of each file (in the import map and on the preload link). Get a new one with:

```bash
curl -s https://cdn.jsdelivr.net/npm/three@VERSION/build/three.module.min.js | openssl dgst -sha384 -binary | base64
```

Finally, replace the `sha256-` hash in the policy with the one the browser console prints. If you import another Three.js addon, add its hash to the import map too.

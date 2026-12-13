# Clabyosh Pinochle

Four-handed partnership pinochle, played the family way (Lawndale "clabyosh" rules):
the auction goes around **once**, the dealer bids last, and if everyone passes the dealer
is stuck at 170.

You can play it in the browser on a phone or a computer:

- **Solo**: you and three computer players.
- **Online**: one person hosts a room and shares a link. Up to 4 people join from their
  own phones or computers. Empty seats can be filled with computer players. For example,
  two people sitting South and North can partner up against two bots.
- **Camera and mic (optional)**: turn on your camera and your video shows in place of
  your avatar at the table. Turn on your mic to talk to the table.
- **Helper panel** (💡), with two switches you can turn on or off:
  - *Show bid suggestions*: a recommended bid using the family conventions (partner,
    selfish, option and saving bids), with the reasoning spelled out. It also reads
    your partner's signal.
  - *Show & highlight my meld*: lists your meld and highlights those cards in your hand.
    It also shows your "contributable points" (meld + 20 per ace) and what each suit
    would be worth as trump.

## Running it

It's a static site with no build step and no server code.

```bash
python3 -m http.server 8080   # then open http://localhost:8080
```

Engine tests (Node 18+):

```bash
npm test
```

## Hosting on GitHub Pages

1. Push this folder to a GitHub repository.
2. In the repo, open **Settings → Pages → Build and deployment**. Choose **Deploy from a branch**,
   then the `main` branch and the `/ (root)` folder.
3. After a minute the game is live at `https://<user>.github.io/<repo>/`.

## How online play works

GitHub Pages can only serve static files, so the game runs **in the host's browser**.
Other players connect straight to the host over WebRTC, using [PeerJS](https://peerjs.com).
PeerJS's free public broker is only used to introduce the browsers to each other.
Video and audio also go directly between players.

- The host must **keep their tab open**. If the host leaves, the game ends.
- If another player drops, a computer plays their seat. They can reload the page and
  join again with the same code to take their seat back. Their browser remembers them.
- A new person can join mid-game by taking over a computer player's seat.
- Each player only receives their own cards, so other hands can't be read from the browser.

## Code layout

| File | What it does |
|---|---|
| `js/cards.js` | Deck, dealing three at a time, sorting |
| `js/meld.js` | Meld rules (categories A, B, C) and contributable points |
| `js/rules.js` | Legal plays (follow suit, must beat, must trump), trick winner, scoring, money |
| `js/advisor.js` | Hand evaluation and bid suggestions using the conventions |
| `js/bot.js` | Computer player |
| `js/game.js` | Game state machine (runs on the host) |
| `js/net.js` | PeerJS host and client |
| `js/media.js` | Camera and mic mesh |
| `js/main.js` | UI |

## Rule interpretations (please confirm)

These are the places where the rules document was unclear. Each needs an answer from the family:

1. **Pack** counts only in trump (the 3.8% odds in the doc match a pack in *any* suit, so the holder bids 270 and names that suit).
2. **Double aces, kings and the like** count as two sets (200 for double aces). The doc gives no special value for them, unlike double pinochle at 140.
3. **Round house** is a flat 240, even though one of its marriages is in trump.
4. **Over-trumping**: when you are out of the led suit and someone has already trumped, you must over-trump if you can. If you can't, you must still play a trump.
5. **Defenders** always keep their meld, even if they take no tricks.
6. The **dealer's partner** can't bid 150/160 without a real opener (80+), so the app blocks it. The doc's penalty for doing it anyway is going bait.
7. Bids go up in steps of 10. There's no cap.
8. "Bidders out" special conventions aren't built in yet. The scoring rule is: the bidding team counts first.

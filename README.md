# Walter Kerning, the grumpy design critic

A grumpy veteran art director with a real point of view. Drop in a screenshot, describe a design, or both. Walter measures it, complains in character, and gives you a concrete fix for every complaint.

## How it works
- No AI model, no server, no build step. Open `index.html`.
- Image checks run on a canvas in your browser: contrast range, number of distinct hues, edge clutter, empty space, outer margins, left/right balance, average saturation.
- Text checks look for common design smells in your description: too many typefaces, tiny text, light gray text, carousels, popups, unlabeled icons, buzzword copy, and more. Mentioning a design system or accessibility earns a grudging nod.
- A grumpiness meter (0 to 10) drives his face and his verdict. "Beg for mercy" lowers it.

## Honest limits
Rules and pixel math, not understanding. The contrast number is the range across the whole image, not a per-text WCAG check. Treat Walter as a sparring partner, not a verdict. The "Try a bad one" example is drawn by the page itself.

Built end to end with AI assistance as a single static page.

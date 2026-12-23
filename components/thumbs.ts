// YouTube keeps each video's picture at a few fixed sizes. The saved link is the 320-wide one, which looks soft on a big card.
const YT = /^(https:\/\/i\.ytimg\.com\/vi\/[^/]+\/)mqdefault\.jpg/;

/** For a card: 480 wide. YouTube has it for every video; its black bars fall outside a 16:9 crop. */
export const sharp = (thumb: string) => thumb.replace(YT, '$1hqdefault.jpg');

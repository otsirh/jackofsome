/**
 * Whether this is a Chrome from before version 123, which was the first to know `light-dark()`. Some of what Chrome 109 does in a way
 * of its own can only be seen, and not asked for. Of most of that it is not known here which version was the last to do it.
 */
export const isOldChrome = () => 'userAgentData' in navigator && !CSS.supports('color', 'light-dark(red, red)');

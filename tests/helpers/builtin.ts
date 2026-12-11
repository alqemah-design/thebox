// Every unit test starts with the built-in content in memory (as the servers do at start-up).
import { useBuiltInContent } from '../../src/shared/builtinContent';

useBuiltInContent();

// Most tests guess or pass right after a question; the reading pause has its own test.
import { setTimings } from '../../src/shared/gameEngine';
setTimings({ revealMs: 0 });

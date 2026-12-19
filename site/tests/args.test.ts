import { describe, expect, it } from 'vitest';
import { parseArgs } from '../src/terminal/args';

describe('parseArgs', () => {
  it('splits on whitespace', () => expect(parseArgs('  bank   pay sam ')).toEqual(['bank', 'pay', 'sam']));
  it('keeps single-quoted text together', () =>
    expect(parseArgs("qpc estimate --query '{ shop { name } }'")).toEqual(['qpc', 'estimate', '--query', '{ shop { name } }']));
  it('keeps double-quoted text together', () => expect(parseArgs('echo "a  b" c')).toEqual(['echo', 'a  b', 'c']));
  it('lets one quote type sit inside the other', () => expect(parseArgs(`x "it's" 'say "hi"'`)).toEqual(['x', "it's", 'say "hi"']));
  it('joins quoted and bare text', () => expect(parseArgs(`--query='a b'`)).toEqual(['--query=a b']));
  it('keeps empty quotes as an empty word', () => expect(parseArgs(`a '' b`)).toEqual(['a', '', 'b']));
  it('closes an open quote at the end', () => expect(parseArgs(`a 'b c`)).toEqual(['a', 'b c']));
  it('returns nothing for blank input', () => expect(parseArgs('   ')).toEqual([]));
});

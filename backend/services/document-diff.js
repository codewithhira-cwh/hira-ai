function splitLines(value) {
  return value.replace(/\r\n?/g,"\n").split("\n");
}

export function compareDocumentText(beforeText,afterText) {
  if(typeof beforeText!=="string"||typeof afterText!=="string"||
     beforeText.length>200000||afterText.length>200000) {
    throw new TypeError("Document text is invalid or exceeds the supported comparison size.");
  }
  const before=splitLines(beforeText);
  const after=splitLines(afterText);
  let prefix=0;
  while(prefix<before.length&&prefix<after.length&&before[prefix]===after[prefix])prefix++;
  let suffix=0;
  while(suffix<before.length-prefix&&suffix<after.length-prefix&&
        before[before.length-1-suffix]===after[after.length-1-suffix])suffix++;
  const beforeChanged=before.slice(prefix,before.length-suffix);
  const afterChanged=after.slice(prefix,after.length-suffix);
  return {
    identical:beforeChanged.length===0&&afterChanged.length===0,
    beforeLineCount:before.length,
    afterLineCount:after.length,
    commonPrefixLines:prefix,
    commonSuffixLines:suffix,
    beforeChangedLines:beforeChanged.length,
    afterChangedLines:afterChanged.length,
    beforeChanged,
    afterChanged
  };
}

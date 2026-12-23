var fonts = require('./fonts');

function defaultFontName() {
  for (var i = 0; i < fonts.families.length; i++) {
    var vs = fonts.families[i].variants;
    for (var j = 0; j < vs.length; j++) {
      if (vs[j].id === fonts.defaultId) return vs[j].name;
    }
  }
  return fonts.families[0].variants[0].name;
}

function fontOptions() {
  return fonts.families.map(function(fam) {
    if (fam.variants.length === 1) {
      return { label: fam.family, value: fam.variants[0].name };
    }
    return {
      label: fam.family,
      value: fam.variants.map(function(v) {
        return { label: v.name, value: v.name };
      })
    };
  });
}

module.exports = [
  {
    type: 'heading',
    defaultValue: 'nfo'
  },
  {
    type: 'text',
    defaultValue: 'The time, in ANSI.'
  },
  {
    type: 'section',
    items: [
      { type: 'heading', defaultValue: 'Time' },
      {
        type: 'select',
        messageKey: 'FontName',
        label: 'Font',
        description: 'Preview every font at <a href="https://tylxr59.github.io/nfo/">tylxr59.github.io/nfo</a>.',
        defaultValue: defaultFontName(),
        options: fontOptions()
      },
      {
        type: 'radiogroup',
        messageKey: 'ClockMode',
        label: 'Clock',
        defaultValue: '0',
        options: [
          { label: 'Follow watch setting', value: '0' },
          { label: '12 hour', value: '1' },
          { label: '24 hour', value: '2' }
        ]
      },
      {
        type: 'toggle',
        messageKey: 'LeadingZero',
        label: 'Leading zero on the hour',
        defaultValue: true
      },
      {
        type: 'radiogroup',
        messageKey: 'DigitSpacing',
        label: 'Digit spacing',
        description: 'Monospaced gives every digit the width of the widest one, so the time never moves. ' +
          'Monospaced, centred keeps that spacing but recentres the time, so it shifts a little when a narrow digit like 1 comes or goes.',
        defaultValue: '0',
        options: [
          { label: 'Proportional', value: '0' },
          { label: 'Monospaced', value: '1' },
          { label: 'Monospaced, centred', value: '2' }
        ]
      }
    ]
  },
  {
    type: 'section',
    items: [
      { type: 'heading', defaultValue: 'Stats' },
      {
        type: 'toggle',
        messageKey: 'WeatherEnabled',
        label: 'Weather',
        description: 'Uses the first weather location in the Pebble app, from the weather provider you chose there. Needs Pebble app 2.0.0 or later.',
        defaultValue: true
      },
      {
        type: 'radiogroup',
        messageKey: 'TempUnit',
        label: 'Temperature',
        defaultValue: '0',
        options: [
          { label: 'Celsius', value: '0' },
          { label: 'Fahrenheit', value: '1' }
        ]
      }
    ]
  },
  {
    type: 'submit',
    defaultValue: 'Save'
  }
];

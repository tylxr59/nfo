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
        description: 'Uses your phone location and Open-Meteo. If GPS temporarily fails, a fix less than 24 hours old can be reused. Turning weather off clears the saved location.',
        defaultValue: true
      },
      {
        type: 'select',
        messageKey: 'WeatherInterval',
        label: 'Weather refresh',
        description: 'Longer intervals use less phone battery. The reading shows -- once it misses three refreshes, or after three hours if that is longer.',
        defaultValue: '60',
        options: [
          { label: 'Every 30 minutes', value: '30' },
          { label: 'Every hour', value: '60' },
          { label: 'Every 2 hours', value: '120' },
          { label: 'Every 3 hours', value: '180' }
        ]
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

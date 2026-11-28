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
    defaultValue: 'The time, set in TheDraw ANSI fonts.'
  },
  {
    type: 'section',
    items: [
      { type: 'heading', defaultValue: 'Time' },
      {
        type: 'select',
        messageKey: 'FontName',
        label: 'Font',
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
        description: 'Uses your phone location and Open-Meteo. Refreshes every 30 minutes.',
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
      },
      {
        type: 'input',
        messageKey: 'TagLine',
        label: 'Tag line',
        description: 'Shown after "nfo ::" along the bottom. Up to 26 characters.',
        defaultValue: 'time.released',
        attributes: { maxlength: 26 }
      }
    ]
  },
  {
    type: 'submit',
    defaultValue: 'Save'
  }
];

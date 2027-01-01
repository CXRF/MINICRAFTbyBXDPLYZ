(function(){
var NEW=[
{title:'Cup Shuffle',icon:'🥤',bg:'linear-gradient(135deg,#8e24aa,#ff7043)',url:'cupshuffle.html',desc:'Follow the ball under the cups! Classic, Endless, Timed and 2-player modes, fake-outs, items, stages and a magician.',tags:['Focus','4 modes','Unlockables']},
{title:'Magic Academy',icon:'🎩',bg:'linear-gradient(135deg,#4527a0,#ff8f00)',url:'magictricks.html',desc:'Learn 72 magic tricks step by step: mind reading, cards, coins, science and show secrets. Practise, quiz, earn stars and coins.',tags:['Learn','72 tricks','Quizzes']},
{title:'Illusion Lab',icon:'👁️',bg:'linear-gradient(135deg,#1e88e5,#e91e63)',url:'illusions.html',desc:'68 optical illusions to test your eyes. Guess, get fooled, see the truth, beat the challenge and the 60-second sprint.',tags:['Illusions','68 illusions','Challenge']}
];
function add(){var grid=document.getElementById('grid');if(!grid)return;var soon=grid.querySelector('a.card.soon');
NEW.forEach(function(g){if(grid.querySelector('a.card[href="'+g.url+'"]'))return;
var a=document.createElement('a');a.className='card';a.href=g.url;
a.innerHTML='<div class="art" style="background:'+g.bg+'">'+g.icon+'<span class="badge">NEW</span></div><div class="body"><h2></h2><p></p><div class="tags"></div><div class="play">Play</div></div>';
a.querySelector('h2').textContent=g.title;a.querySelector('p').textContent=g.desc;
var t=a.querySelector('.tags');g.tags.forEach(function(x){var e=document.createElement('span');e.textContent=x;t.appendChild(e)});
if(soon)grid.insertBefore(a,soon);else grid.appendChild(a)})}
add();
})();

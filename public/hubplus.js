(function(){
var NEW=[
{title:'Jelly Rush',icon:'🫘',bg:'linear-gradient(135deg,#ff6fa8,#7c4dff)',url:'jellyrush.html',desc:'Wobbly 3D party royale! Little runners that tumble and flail, matchmaking lobby, 32 players, 37 maps incl. team matches, 16 abilities, ranks, passes, daily events and 23 skins.',tags:['Party','32 jellies','3 rounds']}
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

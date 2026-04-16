const express = require('express');
const http = require('http');
const app = express();
const server = http.createServer(app);
const { Server } = require('socket.io');
const io = new Server(server);

const userModel = require("./models/user");
const postModel = require("./models/post");
const commentModel = require("./models/comment");
const cookieParser = require('cookie-parser');
const  bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

app.set('view engine', 'ejs');
app.use(express.json());
app.use(express.urlencoded({extended: true}));
app.use(cookieParser());

// Create uploads directory if it doesn't exist
const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// Configure multer for file uploads (use absolute path so it works from any cwd)
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, uploadsDir);
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    const ext = path.extname(file.originalname) || (file.mimetype.startsWith('image/') ? '.jpg' : '.mp4');
    cb(null, file.fieldname + '-' + uniqueSuffix + ext);
  }
});

const fileFilter = (req, file, cb) => {
  // Accept images and videos
  if (file.mimetype.startsWith('image/')) {
    cb(null, true);
  } else if (file.mimetype.startsWith('video/')) {
    cb(null, true);
  } else {
    cb(new Error('Only images and videos are allowed!'), false);
  }
};

const upload = multer({ 
  storage: storage,
  limits: {
    fileSize: 50 * 1024 * 1024 // 50MB limit
  },
  fileFilter: fileFilter
});

// Serve static files from uploads directory (absolute path)
app.use('/uploads', express.static(uploadsDir));

// Socket.io: join rooms per post for real-time comments
io.on('connection', (socket) => {
  socket.on('joinPosts', (postIds) => {
    if (Array.isArray(postIds))
      postIds.forEach(id => socket.join('post:' + id));
  });
});

app.get('/register', (req, res) =>{
 res.render('index');
})
app.get('/login', (req, res) =>{
 res.render('login');
 })
 app.get('/logout', (req, res) =>{
  res.cookie("token","");
 res.redirect('/login');
 })

// Home feed - shows ALL posts from ALL users (like Twitter's global feed)
app.get('/', isLoggedIn, async(req,res) => {
  let currentUser = await userModel.findOne({email: req.user.email}).populate("following");
  let posts = await postModel.find().populate("user").sort({date: -1});
  let uploadError = req.query.uploadError === '1';
  let commentsByPost = {};
  for (const post of posts) {
    const comments = await commentModel.find({ post: post._id }).populate('user').sort({ date: 1 });
    commentsByPost[post._id.toString()] = comments;
  }
  res.render("home", {posts, currentUser, uploadError, commentsByPost});
});

// Profile page
app.get('/profile', isLoggedIn, async(req,res) => {
  let user = await userModel.findOne({email: req.user.email}).populate("posts").populate("followers").populate("following");
  let currentUser = user;
  let avatarError = req.query.avatarError === '1';
  let commentsByPost = {};
  if (user && user.posts && user.posts.length) {
    for (const post of user.posts) {
      const comments = await commentModel.find({ post: post._id }).populate('user').sort({ date: 1 });
      commentsByPost[post._id.toString()] = comments;
    }
  }
  res.render("profile",{user, currentUser, commentsByPost: commentsByPost || {}, avatarError});
});

// Update logged-in user's profile picture
app.post('/profile/avatar', isLoggedIn, (req, res, next) => {
  const referer = req.headers.referer || '/profile';
  req.avatarRedirect = referer.includes('/user/') ? referer : '/profile';
  upload.single('avatar')(req, res, (err) => {
    if (err) return res.redirect(req.avatarRedirect + '?avatarError=1');
    next();
  });
}, async (req, res) => {
  try {
    if (!req.file || !req.file.mimetype || !req.file.mimetype.startsWith('image/')) {
      return res.redirect(req.avatarRedirect + '?avatarError=1');
    }
    const user = await userModel.findOne({ email: req.user.email });
    if (!user) return res.redirect('/login');
    user.avatar = '/uploads/' + req.file.filename;
    await user.save();
    res.redirect(req.avatarRedirect);
  } catch (err) {
    console.error('Avatar upload error:', err);
    res.redirect(req.avatarRedirect + '?avatarError=1');
  }
});

// View other user's profile
app.get('/user/:id', isLoggedIn, async(req,res) => {
  let user = await userModel.findOne({_id: req.params.id}).populate("posts").populate("followers").populate("following");
  let currentUser = await userModel.findOne({email: req.user.email}).populate("following");
  if(!user) return res.redirect("/");
  let isOwnProfile = user._id.toString() === currentUser._id.toString();
  let avatarError = req.query.avatarError === '1';
  res.render("userProfile", {user, currentUser, isOwnProfile, avatarError});
});

// Explore/Discover users
app.get('/explore', isLoggedIn, async(req,res) => {
  let currentUser = await userModel.findOne({email: req.user.email}).populate("following");
  let users = await userModel.find({_id: {$ne: currentUser._id}}).populate("posts").limit(20);
  res.render("explore", {users, currentUser});
});

// Follow/Unfollow user
app.get('/follow/:id', isLoggedIn, async(req,res) => {
  let currentUser = await userModel.findOne({email: req.user.email});
  let targetUser = await userModel.findOne({_id: req.params.id});
  
  if(!targetUser || currentUser._id.toString() === targetUser._id.toString()) {
    return res.redirect(req.headers.referer || "/explore");
  }
  
  let targetUserIdString = targetUser._id.toString();
  let followingArray = currentUser.following ? currentUser.following.map(f => f.toString()) : [];
  
  if(followingArray.indexOf(targetUserIdString) === -1) {
    // Follow
    if(!currentUser.following) currentUser.following = [];
    if(!targetUser.followers) targetUser.followers = [];
    currentUser.following.push(targetUser._id);
    targetUser.followers.push(currentUser._id);
  } else {
    // Unfollow
    currentUser.following = currentUser.following.filter(f => f.toString() !== targetUserIdString);
    targetUser.followers = targetUser.followers.filter(f => f.toString() !== currentUser._id.toString());
  }
  
  await currentUser.save();
  await targetUser.save();
  res.redirect(req.headers.referer || "/explore");
});

 app.get('/like/:id' , isLoggedIn, async (req,res) => {
 let post = await postModel.findOne({_id: req.params.id});
 
 if(!post) return res.redirect("/");
 
 // Convert userid to string for comparison
 let userIdString = req.user.userid.toString();
 let likesArray = post.likes.map(like => like.toString());
 
 if(likesArray.indexOf(userIdString) === -1) {
  // User hasn't liked yet - add like
  post.likes.push(req.user.userid);
 } else {
  // User already liked - remove like
  post.likes = post.likes.filter(like => like.toString() !== userIdString);
 }
 
 await post.save();
 res.redirect(req.headers.referer || "/");
 });

// ---------- Comments API (JSON) for real-time ----------
// Add comment (or reply when parentId provided)
app.post('/api/post/:postId/comment', isLoggedIn, express.json(), async (req, res) => {
  try {
    const user = await userModel.findById(req.user.userid);
    if (!user) return res.status(401).json({ error: 'User not found' });
    const { content, parentId } = req.body;
    if (!content || !content.trim()) return res.status(400).json({ error: 'Content required' });
    const post = await postModel.findById(req.params.postId);
    if (!post) return res.status(404).json({ error: 'Post not found' });
    const comment = await commentModel.create({
      post: post._id,
      user: user._id,
      content: content.trim(),
      parent: parentId || null
    });
    await comment.populate('user');
    const room = 'post:' + req.params.postId;
    io.to(room).emit('newComment', { comment: comment.toObject(), parentId: parentId || null });
    res.json(comment);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to add comment' });
  }
});

// Like/unlike comment
app.get('/api/comment/:commentId/like', isLoggedIn, async (req, res) => {
  try {
    const comment = await commentModel.findById(req.params.commentId);
    if (!comment) return res.status(404).json({ error: 'Comment not found' });
    const uid = req.user.userid.toString();
    const idx = comment.likes.map(l => l.toString()).indexOf(uid);
    if (idx === -1) comment.likes.push(req.user.userid);
    else comment.likes.splice(idx, 1);
    await comment.save();
    const room = 'post:' + comment.post.toString();
    io.to(room).emit('commentLiked', { commentId: comment._id.toString(), likes: comment.likes.length });
    res.json({ likes: comment.likes.length });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to like' });
  }
});

 app.get('/edit/:id' , isLoggedIn, async (req,res) => {
 let post = await postModel.findOne({_id: req.params.id});
 res.render("edit" , {post});

 

 });
 app.post('/update/:id' , isLoggedIn, async (req,res) => {
 let post = await postModel.findOneAndUpdate({_id: req.params.id} , {content: req.body.content});
 res.redirect("/profile");
});

// Delete post
app.get('/delete/:id', isLoggedIn, async(req,res) => {
  let post = await postModel.findOne({_id: req.params.id}).populate("user");
  if(post && post.user.email === req.user.email) {
    await postModel.findByIdAndDelete(req.params.id);
    let user = await userModel.findOne({email: req.user.email});
    user.posts = user.posts.filter(p => p.toString() !== req.params.id);
    await user.save();
  }
  res.redirect("/profile");
});
 app.post('/post', isLoggedIn, (req, res, next) => {
  upload.single('media')(req, res, (err) => {
    if (err) {
      console.error('Upload error:', err);
      return res.redirect("/?uploadError=1");
    }
    next();
  });
}, async(req,res) => {
  try {
    let user = await userModel.findOne({email: req.user.email });
    let content = (req.body && req.body.content) ? req.body.content : "";

    let postData = {
      user: user._id,
      content: content.trim(),
      mediaType: 'none',
      image: '',
      video: ''
    };

    // Handle file upload - req.file is set by multer when a file was sent
    if (req.file && req.file.filename) {
      const fileType = req.file.mimetype.startsWith('image/') ? 'image' : 'video';
      postData.mediaType = fileType;
      if (fileType === 'image') {
        postData.image = '/uploads/' + req.file.filename;
      } else {
        postData.video = '/uploads/' + req.file.filename;
      }
    }

    let post = await postModel.create(postData);
    user.posts.push(post._id);
    await user.save();
    res.redirect("/");
  } catch(err) {
    console.error('Error creating post:', err);
    res.redirect("/");
  }
 });

app.post('/register', async (req,res)=>{
      let {email, password,username, name, age } = req.body;
      
      let user = await   userModel.findOne({email});
      if(user) return res.status(500).send("User already registered")

      bcrypt.genSalt( 10,  (err, salt) => {
          bcrypt.hash(password, salt, async (err, hash) =>{
           let user = await userModel.create({
            name,
            username,
            age,
            email,
            password: hash
           })
              let token = jwt.sign({email: email, userid: user._id}, "secret");
              res.cookie("token" , token );
              res.redirect("/");
     
  })
});
});
app.post('/login', async (req,res)=>{
      let {email, password } = req.body;
      
      let user = await   userModel.findOne({email});
      if(! user) return res.status(500).send("Something went wrong");

      bcrypt.compare(password, user.password, (err, result) =>{
        if(result) {
          
          let token = jwt.sign({email: email, userid: user._id}, "secret");
              res.cookie("token" , token );
              res.redirect("/");
        }
        else res.redirect("/login");
      })
});
//profile page
function isLoggedIn(req, res, next) {
  if(!req.cookies.token || req.cookies.token === "") {
    return res.redirect("/login");
  }
  
  try {
    let data = jwt.verify(req.cookies.token, "secret");
    req.user = data;
    next();
  } catch(err) {
    // Token is invalid or expired
    res.cookie("token", "");
    res.redirect("/login");
  }
}
app.listen(5000,()=>{
  console.log("Server is running on port 5000");
});